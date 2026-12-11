import assert from "node:assert/strict";
import test from "node:test";
import { createUnipileClient } from "./client.js";

const key = "test-private-value";
const env = {
  UNIPILE_API_KEY: key,
  UNIPILE_BASE_URL: "https://api.unipile.com/v2",
};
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
  for (const name of Object.keys(env)) {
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
