import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createApp } from "./app.js";
import { conversationStore } from "./conversations.js";
import { messageStore } from "./messages.js";
import { workspaceStore } from "./workspaces.js";

test("conversation API with isolated SQL fixtures", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    ATTACH ':memory:' AS public;
    CREATE TABLE public.workspaces(id TEXT, owner_user_id TEXT, name TEXT, created_at TEXT, updated_at TEXT);
    CREATE TABLE public.connected_accounts(id TEXT, workspace_id TEXT, channel TEXT,status TEXT,provider TEXT,gmail_send INTEGER);
    CREATE TABLE public.contacts(id TEXT, workspace_id TEXT, connected_account_id TEXT, display_name TEXT);
    CREATE TABLE public.conversations(id TEXT, workspace_id TEXT, connected_account_id TEXT, contact_id TEXT,
      subject TEXT, status TEXT, is_unread INTEGER, is_priority INTEGER, needs_reply INTEGER, created_at TEXT, updated_at TEXT);
    CREATE TABLE public.messages(id TEXT, workspace_id TEXT, conversation_id TEXT, direction TEXT, body TEXT,
      status TEXT, sent_at TEXT, created_at TEXT,send_request_id TEXT,send_attempt INTEGER,send_started_at TEXT,error_code TEXT);
  `);
  const id = (n: number) =>
    "10000000-0000-0000-0000-" + String(n).padStart(12, "0");
  const [own, foreign, empty, first, second, hidden] = [1, 2, 3, 4, 5, 6].map(
    id,
  );
  for (const [workspace, owner] of [
    [own, "alice"],
    [empty, "alice"],
    [foreign, "bob"],
  ]) {
    db.prepare(
      "INSERT INTO public.workspaces VALUES (?, ?, 'Workspace', '2020', '2020')",
    ).run(workspace, owner);
    db.prepare(
      "INSERT INTO public.connected_accounts VALUES (?, ?, 'email','active','google',0)",
    ).run(workspace, workspace);
    db.prepare("INSERT INTO public.contacts VALUES (?, ?, ?, 'Contact')").run(
      workspace,
      workspace,
      workspace,
    );
  }
  for (const [conversation, workspace] of [
    [first, own],
    [second, own],
    [hidden, foreign],
  ]) {
    db.prepare(
      `INSERT INTO public.conversations VALUES (?, ?, ?, ?, NULL, 'open', 1, 0, 1, '2020', '2020')`,
    ).run(conversation, workspace, workspace, workspace);
  }
  const insert = db.prepare(
    "INSERT INTO public.messages VALUES (?, ?, ?, ?, ?, ?, ?, ?,NULL,0,NULL,NULL)",
  );
  insert.run(
    id(7),
    own,
    first,
    "incoming",
    "Imported",
    "received",
    "2021",
    "2025",
  );
  insert.run(id(8), own, first, "outgoing", "Pending", "pending", null, "2023");
  insert.run(
    id(9),
    own,
    first,
    "incoming",
    "Latest",
    "received",
    "2023",
    "2024",
  );
  insert.run(
    id(10),
    foreign,
    hidden,
    "incoming",
    "Private",
    "received",
    "2026",
    "2026",
  );

  // SQLite returns plain records. Keep the fixture adapter separate from the pg runtime.
  async function query<Row>(
    sql: string,
    values: (string | number | boolean)[],
  ) {
    const bindings = Object.fromEntries(
      values.map((value, i) => [
        `$${i + 1}`,
        typeof value === "boolean" ? Number(value) : value,
      ]),
    );
    return { rows: db.prepare(sql).all(bindings) as Row[] };
  }
  const app = createApp(
    async (token) => (token === "alice" ? { id: token, email: null } : null),
    workspaceStore(query),
    conversationStore(query),
    messageStore(query),
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  );
  const address = server.address();
  assert(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const list = (workspace: string) =>
    `/api/workspaces/${workspace}/conversations`;
  const detail = `${list(own)}/${first}`;
  const history = detail + "/messages";
  async function get(path: string, status = 200, authenticated = true) {
    const response = await fetch(origin + path, {
      headers: authenticated ? { Authorization: "Bearer alice" } : {},
    });
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  }
  await t.test(
    "authentication precedes each read; invalid identifiers and pages are rejected",
    async () => {
      for (const path of [list(own), detail, history])
        await get(path, 401, false);
      for (const path of [
        list("invalid"),
        list(own) + "/bad",
        list(own) + "/bad/messages",
      ])
        await get(path, 400);
      for (const path of [list(own), history]) {
        for (const params of [
          "limit=0",
          "limit=51",
          "limit=1&limit=2",
          "offset=-1",
          "offset=0.5",
          "offset=9007199254740992",
        ])
          await get(path + "?" + params, 400);
      }
    },
  );
  await t.test(
    "foreign, unknown and wrongly nested resources are inaccessible",
    async () => {
      assert.deepEqual(
        await get(list(foreign), 404),
        await get(list(id(99)), 404),
      );
      for (const suffix of ["", "/messages"]) {
        const missing = await get(list(own) + "/" + id(99) + suffix, 404);
        for (const [ws, conv] of [
          [foreign, hidden],
          [own, hidden],
          [empty, first],
        ]) {
          assert.deepEqual(
            await get(list(ws) + "/" + conv + suffix, 404),
            missing,
          );
        }
      }
      assert.deepEqual(await get(list(empty)), []);
    },
  );
  await t.test(
    "inbox metadata, latest preview, empty histories and pagination",
    async () => {
      const rows = await get(list(own));
      assert.deepEqual(
        rows.map((row: { id: string }) => row.id),
        [first, second],
      );
      assert.equal(rows[0].lastMessagePreview, "Latest");
      assert.equal(rows[0].lastMessageAt, "2023");
      assert.equal(rows[0].contactDisplayName, "Contact");
      assert.equal(rows[0].channel, "email");
      assert.equal(rows[1].lastMessagePreview, null);
      assert.deepEqual(await get(detail), rows[0]);
      assert.deepEqual(await get(list(own) + "?limit=1&offset=1"), [rows[1]]);
      assert.deepEqual(await get(list(own) + "/" + second + "/messages"), []);
    },
  );
  await t.test(
    "history uses original timestamps, null fallback and ID tie-breaking",
    async () => {
      const rows = await get(history);
      assert.deepEqual(
        rows.map((row: { body: string }) => row.body),
        ["Imported", "Pending", "Latest"],
      );
      assert.equal(rows[1].sentAt, null);
      assert.deepEqual(await get(history + "?limit=1&newest=true"), [rows[2]]);
      assert.deepEqual(await get(history + "?limit=1&offset=1"), [rows[1]]);
    },
  );
  async function patch(
    path: string,
    body: string,
    status: number,
    authenticated = true,
  ) {
    const response = await fetch(origin + path, {
      method: "PATCH",
      body,
      headers: {
        "Content-Type": "application/json",
        ...(authenticated ? { Authorization: "Bearer alice" } : {}),
      },
    });
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  }
  await t.test(
    "PATCH verifies ownership, identifiers and strict partial input",
    async () => {
      const body = '{"isUnread":false}';
      await patch(detail, body, 401, false);
      for (const path of [
        list(foreign) + "/" + hidden,
        list(own) + "/" + hidden,
        list(empty) + "/" + first,
        list(own) + "/" + id(99),
      ])
        await patch(path, body, 404);
      for (const path of [
        list("invalid") + "/" + first,
        list(own) + "/invalid",
      ])
        await patch(path, body, 400);
      for (const invalid of [
        "{",
        "{}",
        "[]",
        "null",
        '{"status":"closed"}',
        '{"isPriority":1}',
        '{"needsReply":"false"}',
        '{"id":"other","isUnread":false}',
        '{"owner_user_id":"bob"}',
        " ".repeat(5000) + body,
      ])
        await patch(detail, invalid, 400);
      assert.equal(
        await conversationStore(query).update(foreign, "alice", hidden, {
          isUnread: false,
        }),
        null,
      );
      assert.equal(
        db
          .prepare("SELECT is_unread FROM public.conversations WHERE id = ?")
          .get(hidden)?.is_unread,
        1,
      );
    },
  );
  await t.test(
    "PATCH returns confirmed fields and the database timestamp",
    async () => {
      db.exec(`CREATE TRIGGER public.touch BEFORE UPDATE OF status,is_unread,is_priority,needs_reply ON conversations
      BEGIN UPDATE conversations SET updated_at='2026' WHERE id=OLD.id; END`);
      const before = await get(detail);
      const partial = await patch(detail, '{"isUnread":false}', 200);
      assert.deepEqual(partial, { ...before, isUnread: 0, updatedAt: "2026" });
      const full = await patch(
        detail,
        '{"isPriority":true,"needsReply":false,"status":"resolved"}',
        200,
      );
      assert.deepEqual(full, {
        ...partial,
        isPriority: 1,
        needsReply: 0,
        status: "resolved",
      });
      assert.deepEqual(await get(detail), full);
      db.exec(
        "CREATE TRIGGER public.reject_write BEFORE UPDATE ON conversations BEGIN SELECT RAISE(ABORT,'private'); END",
      );
      assert.deepEqual(await patch(detail, '{"status":"open"}', 500), {
        error: "Workspace operation failed",
      });
    },
  );
  await t.test("database failures return generic JSON", async () => {
    db.exec("DROP TABLE public.messages");
    for (const path of [list(own), detail, history]) {
      assert.deepEqual(await get(path, 500), {
        error: "Workspace operation failed",
      });
    }
  });
});
