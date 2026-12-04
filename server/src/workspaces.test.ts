import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createApp } from "./app.js";
import { workspaceStore } from "./workspaces.js";

test("workspace API with isolated storage", async (t) => {
  // Run the production SQL against private, in-memory fixtures. No pg pool is opened.
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.function("new_uuid", () => randomUUID());
  db.exec(`
    ATTACH DATABASE ':memory:' AS public;
    CREATE TABLE public.workspaces (
      id TEXT PRIMARY KEY DEFAULT (new_uuid()), owner_user_id TEXT NOT NULL,
      name TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);
  const store = workspaceStore(async (sql, values) => {
    const bindings = Object.fromEntries(
      values.map((value, i) => [`$${i + 1}`, value]),
    );
    const rows = db
      .prepare(sql)
      .all(bindings)
      .map((row) => ({
        id: String(row.id),
        name: String(row.name),
        createdAt: new Date(String(row.createdAt) + "Z"),
        updatedAt: new Date(String(row.updatedAt) + "Z"),
      }));
    return { rows };
  });
  const alice = randomUUID();
  const bob = randomUUID();
  const server = createApp(async (token) => {
    const id = token === "alice" ? alice : token === "bob" ? bob : null;
    return id ? { id, email: null } : null;
  }, store).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  const address = server.address();
  assert(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}/api/workspaces`;
  async function request(token: string, path = "", body?: unknown) {
    const headers = new Headers({
      "content-type": "application/json",
      "x-user-id": bob,
    });
    if (token) headers.set("authorization", `Bearer ${token}`);
    const response = await fetch(base + path, {
      headers,
      method: body === undefined ? "GET" : "POST",
      body: JSON.stringify(body),
    });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response;
  }

  await t.test(
    "all three routes require authentication before validation",
    async () => {
      assert.equal((await request("")).status, 401);
      assert.equal((await request("", "/invalid")).status, 401);
      assert.equal((await request("", "", {})).status, 401);
      assert.deepEqual(await (await request("alice")).json(), []);
    },
  );
  await t.test(
    "invalid names and client-supplied ownership fields are rejected",
    async () => {
      for (const body of [
        {},
        [],
        { name: 7 },
        { name: " " },
        { name: "a\0b" },
        { name: "x".repeat(101) },
        { name: "team", owner_user_id: bob },
        { name: "team", ownerUserId: bob },
      ]) {
        assert.equal((await request("alice", "", body)).status, 400);
      }
      assert.deepEqual(await (await request("alice")).json(), []);
    },
  );
  await t.test(
    "create, list and lookup isolate two owners using the verified identity",
    async () => {
      const result = await request("alice", `?owner_user_id=${bob}`, {
        name: "  Alice's team  ",
      });
      assert.equal(result.status, 201);
      const workspace = await result.json();
      assert.equal(workspace.name, "Alice's team");
      assert.equal(
        db
          .prepare("SELECT owner_user_id FROM public.workspaces WHERE id = ?")
          .get(workspace.id)?.owner_user_id,
        alice,
      );
      assert.equal(
        (await request("alice", "", { name: "Second" })).status,
        201,
      );
      const other = await (
        await request("bob", "", { name: "Bob's team" })
      ).json();
      const list = await request("alice", `?owner_user_id=${bob}`);
      assert.equal(list.status, 200);
      assert.deepEqual(
        (await list.json()).map((row: { name: string }) => row.name).sort(),
        ["Alice's team", "Second"],
      );
      assert.deepEqual(await (await request("bob")).json(), [other]);
      const own = await request("alice", "/" + workspace.id);
      assert.equal(own.status, 200);
      assert.deepEqual(await own.json(), workspace);
      const foreign = await request("alice", "/" + other.id);
      const missing = await request("alice", "/" + randomUUID());
      assert.equal(foreign.status, 404);
      assert.equal(missing.status, 404);
      assert.deepEqual(await foreign.json(), await missing.json());
      assert.equal((await request("alice", "/invalid")).status, 400);
    },
  );
  await t.test("database failures return only a generic error", async () => {
    db.exec("DROP TABLE public.workspaces");
    for (const response of [
      await request("alice"),
      await request("alice", "/" + randomUUID()),
      await request("alice", "", { name: "Example" }),
    ]) {
      assert.equal(response.status, 500);
      assert.deepEqual(await response.json(), {
        error: "Workspace operation failed",
      });
    }
  });
});
