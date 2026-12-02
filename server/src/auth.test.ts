import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createApp } from "./app.js";
import type { VerifyAccessToken } from "./auth.js";

test("Express authentication", async (t) => {
  const verified = { id: "verified-user-id", email: "person@example.test" };
  const seen: string[] = [];
  const verify: VerifyAccessToken = async (token) => {
    seen.push(token);
    if (token === "valid-token") return verified;
    if (token === "provider-failure")
      throw new Error("private provider details");
    return null;
  };
  const server = createApp(verify).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;

  await t.test(
    "health is available without an Authorization header",
    async () => {
      const response = await fetch(`${base}/api/health`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        status: "ok",
        service: "brevra-api",
      });
      assert.deepEqual(seen, []);
    },
  );

  await t.test(
    "rejects missing Authorization without calling the provider",
    async () => {
      const response = await fetch(`${base}/api/me?userId=unverified`);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("www-authenticate"), "Bearer");
      assert.deepEqual(await response.json(), { error: "Unauthorized" });
      assert.deepEqual(seen, []);
    },
  );

  await t.test("rejects malformed or combined credentials", async () => {
    for (const authorization of [
      "Bearer",
      "Basic valid-token",
      "Bearer one two",
      "Bearer one, Bearer two",
    ]) {
      const response = await fetch(`${base}/api/me`, {
        headers: { authorization },
      });
      assert.equal(response.status, 401);
      assert.deepEqual(await response.json(), { error: "Unauthorized" });
    }
    assert.deepEqual(seen, []);
  });

  await t.test("rejects invalid and expired tokens", async () => {
    for (const token of ["invalid-token", "expired-token"]) {
      const response = await fetch(`${base}/api/me`, {
        headers: { authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 401);
      assert.equal(
        response.headers.get("www-authenticate"),
        'Bearer error="invalid_token"',
      );
      assert.deepEqual(await response.json(), { error: "Unauthorized" });
      assert.equal(seen.at(-1), token);
    }
  });

  await t.test(
    "returns only the verified identity even if the request supplies another ID",
    async () => {
      const response = await fetch(`${base}/api/me?userId=spoofed`, {
        headers: {
          authorization: "bearer valid-token",
          "x-user-id": "spoofed",
        },
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.deepEqual(await response.json(), verified);
      assert.equal(seen.at(-1), "valid-token");
    },
  );

  await t.test("returns a generic 503 on provider failure", async () => {
    const response = await fetch(`${base}/api/me`, {
      headers: { authorization: "Bearer provider-failure" },
    });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), {
      error: "Authentication unavailable",
    });
  });
});
