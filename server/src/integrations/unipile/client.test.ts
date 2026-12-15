import assert from "node:assert/strict";
import test from "node:test";
import { createUnipileClient } from "./client.js";

const key = "test-private-value";
const env = {
  UNIPILE_CALLBACK_ORIGIN: "https://receiver.example.test",
  BREVRA_FRONTEND_ORIGIN: "http://localhost:5173",
  UNIPILE_API_KEY: key,
  UNIPILE_BASE_URL: "https://api.unipile.com/v2",
};

test("send contracts require a single verifiable provider id and never retry a timeout", async () => {
  for (const message_id of [null, ["one", "two"], "", undefined]) {
    const source = createUnipileClient(env, async () =>
      Response.json({ object: "MessageSent", message_id }),
    );
    await assert.rejects(source.sendLinkedIn("acc_one", "existing", "text"));
  }
  let calls = 0;
  const source = createUnipileClient(
    env,
    async (_url, init) => {
      calls++;
      return new Promise<Response>((_, reject) => {
        const timer = setTimeout(() => reject(Error("timeout missing")), 500);
        init?.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(Error());
        });
      });
    },
    10,
  );
  await assert.rejects(
    source.sendEmail(
      "acc_one",
      "peer@example.test",
      "reference",
      "subject",
      "text",
    ),
    /timed out/,
  );
  assert.equal(calls, 1);
});

test("v2 Hosted Auth uses mutually exclusive Google and reconnect variants with read-only permissions", async () => {
  for (const id of [undefined, "acc_one"]) {
    let payload;
    const expires = new Date(Date.now() + 600000);
    const link = "https://auth.unipile.com/session";
    const client = createUnipileClient(env, async (url, init) => {
      payload = {
        url: String(url),
        method: init?.method,
        redirect: init?.redirect,
        body: JSON.parse(String(init?.body)),
      };
      return Response.json({ object: "HostedAuthLink", link });
    });
    assert.equal(await client.hostedLink("nonce", expires, id), link);
    assert.deepEqual(payload, {
      url: "https://api.unipile.com/v2/auth/link",
      method: "POST",
      redirect: "error",
      body: {
        state: "nonce",
        expires_on: expires.toISOString(),
        redirect_uri:
          env.UNIPILE_CALLBACK_ORIGIN + "/api/webhooks/unipile/return",
        config: {
          google: {
            oauth_scope: [
              "openid",
              "email",
              "https://www.googleapis.com/auth/gmail.readonly",
            ],
          },
        },
        ...(id ? { account_id: id } : { providers: ["google"] }),
      },
    });
  }
});

test("Hosted Auth rejects malformed links, credentials, lookalikes and invalid callback origins", async () => {
  for (const link of [
    undefined,
    null,
    "",
    "http://auth.unipile.com/session",
    "https://auth.unipile.com.evil.test",
    "https://key@auth.unipile.com/login",
    "https://auth.unipile.com:8443/login",
    "javascript:alert(1)",
  ]) {
    const client = createUnipileClient(env, async () =>
      Response.json({ object: "HostedAuthLink", link }),
    );
    await assert.rejects(
      client.hostedLink("nonce", new Date()),
      /Invalid Hosted Auth/,
    );
  }
  for (const origin of [
    "http://receiver.test",
    "https://receiver.test/path",
    "https://receiver.test?next=evil",
  ]) {
    const client = createUnipileClient(
      { ...env, UNIPILE_CALLBACK_ORIGIN: origin },
      async () => {
        throw Error();
      },
    );
    await assert.rejects(
      client.hostedLink("nonce", new Date()),
      /Invalid authentication return/,
    );
  }
});

test("direct verification rejects substitution and distinguishes Gmail from other products and locks", async () => {
  const verify = (fields: object) =>
    createUnipileClient(env, async () =>
      Response.json({
        ...account,
        name: "test@example.test",
        is_locked: false,
        ...fields,
      }),
    ).gmailAccount("acc_one");
  await assert.rejects(verify({ provider: "outlook" }));
  await assert.rejects(verify({ id: "acc_other" }));
  assert.equal((await verify({ is_locked: true })).status, "paused");
  for (const [gmail, expected] of [
    ["running", "active"],
    ["errored", "unavailable"],
    ["disconnected", "reauth_required"],
  ]) {
    assert.equal(
      (
        await verify({
          status: "partial",
          metadata: {
            products_connection_status: { gmail, calendar: "disconnected" },
          },
        })
      ).status,
      expected,
    );
  }
  assert.equal(
    (await verify({ metadata: {}, oauth_scope: "openid,email" })).status,
    "ineligible",
  );
  assert.equal(
    (
      await verify({
        metadata: {},
        oauth_scope:
          "openid,email,https://www.googleapis.com/auth/gmail.readonly",
      })
    ).status,
    "active",
  );
});
const account = {
  object: "Account",
  id: "acc_one",
  provider: "google",
  status: "running",
  name: "private-name",
  metadata: {
    products_connection_status: { gmail: "running" },
    custom_data: { key },
  },
};
const page = (data: unknown[], has_more = false) =>
  Response.json({ object: "Accounts", data, has_more });

test("requires both settings and accepts only the v2 HTTPS base", () => {
  for (const name of ["UNIPILE_API_KEY", "UNIPILE_BASE_URL"]) {
    assert.throws(
      () => createUnipileClient({ ...env, [name]: "" }),
      new RegExp(name),
    );
  }
  for (const base of [
    "http://api.unipile.com/v2",
    "https://elsewhere.test/v2",
    env.UNIPILE_BASE_URL + "?secret",
    "https://api.unipile.com/v1",
    "https://key@api.unipile.com/v2",
  ]) {
    assert.throws(
      () => createUnipileClient({ ...env, UNIPILE_BASE_URL: base }),
      /Invalid UNIPILE_BASE_URL/,
    );
  }
});

test("lists normalized accounts using offset pages and server credentials", async () => {
  const urls: string[] = [];
  const client = createUnipileClient(env, async (url, init) => {
    urls.push(String(url));
    assert.equal(new Headers(init?.headers).get("X-API-KEY"), key);
    assert.equal(init?.method, "GET");
    assert.equal(init.redirect, "error");
    return urls.length === 1 ? page([account], true) : page([]);
  });
  const accounts = await client.listAccounts();
  assert.deepEqual(
    urls,
    [0, 20].map(
      (n) => env.UNIPILE_BASE_URL + "/accounts/?limit=20&offset=" + n,
    ),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(accounts)), [
    {
      id: "acc_one",
      provider: "google",
      status: "running",
      products: { gmail: "running" },
    },
  ]);
  assert.deepEqual(
    await createUnipileClient(env, async () => page([])).listAccounts(),
    [],
  );
});

test("listAccounts preserves a paused account status", async () => {
  const client = createUnipileClient(env, async () =>
    page([{ ...account, status: "paused" }]),
  );
  const [result] = await client.listAccounts();
  assert.equal(result.status, "paused");
});

for (const [status, message] of [
  [401, /credentials/],
  [403, /permission/],
  [429, /rate limit/],
  [503, /503/],
] as const) {
  test(`sanitizes HTTP ${status}`, async () => {
    const request = async () => new Response(key, { status });
    await assert.rejects(
      createUnipileClient(env, request).listAccounts(),
      (err: Error) => message.test(err.message) && !String(err).includes(key),
    );
  });
}

test("sanitizes network failures and rejects invalid response shapes", async () => {
  await assert.rejects(
    createUnipileClient(env, async () => {
      throw Error(key);
    }).listAccounts(),
    { message: "Could not reach Unipile or read its response." },
  );
  for (const response of [
    new Response(key),
    Response.json({}),
    page([], true),
    page([{}]),
    page([
      { ...account, metadata: { products_connection_status: { gmail: key } } },
    ]),
  ]) {
    await assert.rejects(
      createUnipileClient(env, async () => response).listAccounts(),
      { message: "Invalid Unipile account-list response." },
    );
  }
});

test("handles timeout and caller cancellation during a request", async () => {
  const pending: typeof fetch = async (_, init) =>
    new Promise((_, reject) => {
      const timer = setTimeout(
        () => reject(Error("unexpected completion")),
        1000,
      );
      init?.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(Error(key));
      });
    });
  await assert.rejects(
    createUnipileClient(env, pending, 5).listAccounts(),
    /timed out/,
  );
  const controller = new AbortController();
  const result = createUnipileClient(env, pending).listAccounts(
    controller.signal,
  );
  controller.abort(key);
  await assert.rejects(result, /cancelled/);
});
