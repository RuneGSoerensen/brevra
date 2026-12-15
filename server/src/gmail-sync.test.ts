import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { createApp } from "./app.js";
import { workspaceStore } from "./workspaces.js";
import { messageStore } from "./messages.js";
import { DatabaseSync } from "node:sqlite";
import { createUnipileClient } from "./integrations/unipile/client.js";
import { parseEmail } from "./integrations/unipile/email.js";
import { collectHistory, mapThread } from "./gmail-history.js";
import { persistThread, type Session } from "./gmail-store.js";
import { conversationStore } from "./conversations.js";

const mailbox = "owner@example.test";
const raw = {
  object: "Email",
  id: "native",
  message_id: "header",
  thread_id: "thread",
  date: "2025-01-02T03:04:05.000Z",
  folders: ["INBOX"],
  is_unread: true,
  body: "<b>HTML</b>",
  body_plain: "Plain text",
  snippet: "preview",
  subject: "Subject",
  from: [{ email: " PEER@Example.test " }],
  to: [{ email: mailbox }],
  cc: [],
  bcc: [],
};
const email = parseEmail(raw);
const env = {
  UNIPILE_API_KEY: "fixture",
  UNIPILE_BASE_URL: "https://api.unipile.com/v2",
};

test("maps stable identities, original time, text and confirmed direction", () => {
  const outgoing = parseEmail({
    ...raw,
    id: "sent",
    from: raw.to,
    to: raw.from,
    folders: ["SENT"],
    body_plain: "",
  });
  const result = mapThread([email, email, outgoing], email, mailbox);
  assert.deepEqual(
    result.messages.map((m) => [
      m.id,
      m.contact.email,
      m.body,
      m.date,
      m.outgoing,
    ]),
    [
      ["native", "peer@example.test", "Plain text", raw.date, false],
      ["sent", "peer@example.test", "preview", raw.date, true],
    ],
  );
  assert.equal(result.id, "thread");
  const single = parseEmail({ ...raw, thread_id: undefined });
  assert.equal(mapThread([single], single, mailbox).id, "single:native");
  for (const patch of [
    { thread_id: " " },
    { id: "" },
    { date: "yesterday" },
    { folders: null },
    { from: [{}] },
  ])
    assert.throws(() => parseEmail({ ...raw, ...patch }));
  for (const patch of [
    { folders: ["DRAFT"] },
    { folders: ["SPAM"] },
    { from: raw.to },
  ]) {
    const item = parseEmail({ ...raw, ...patch });
    assert.equal(mapThread([item], item, mailbox).skipped, 1);
  }
});

test("verifies the configured account and independent Gmail product health", async () => {
  for (const [id, gmail, valid] of [
    ["acc_one", "running", true],
    ["acc_other", "running", false],
    ["acc_one", "errored", false],
  ] as const) {
    const client = createUnipileClient(env, async () =>
      Response.json({
        object: "Account",
        id,
        provider: "google",
        is_locked: false,
        status: "degraded",
        name: mailbox,
        metadata: {
          products_connection_status: { gmail, calendar: "errored" },
        },
      }),
    );
    if (valid) assert.equal(await client.gmailIdentity("acc_one"), mailbox);
    else await assert.rejects(client.gmailIdentity("acc_one"));
  }
});

test("bounded GET-only cursor and offset paging handles overlap and a failed thread", async () => {
  for (const cursor of [undefined, "next"]) {
    let pages = 0;
    const client = createUnipileClient(env, async (input, init) => {
      const url = new URL(String(input));
      assert.equal(init?.method, "GET");
      if (url.pathname.endsWith("/emails")) {
        if (pages && cursor)
          assert.deepEqual([...url.searchParams], [["cursor", cursor]]);
        else {
          assert.equal(url.searchParams.get("limit"), "2");
          assert.equal(
            url.searchParams.get("exclude_folder"),
            "SPAM,TRASH,DRAFT",
          );
        }
        if (++pages === 1)
          return Response.json({ data: [raw, raw], next_cursor: cursor });
        assert.equal(
          url.searchParams.get(cursor ? "cursor" : "offset"),
          cursor ?? "2",
        );
        return Response.json({
          data: [{ ...raw, id: "second", thread_id: "other" }],
        });
      }
      if (url.pathname.endsWith("/threads/other"))
        return new Response(null, { status: 503 });
      assert.equal(url.pathname, "/v2/acc_one/threads/thread");
      return Response.json({ object: "Thread", id: "thread", emails: [raw] });
    });
    const batch = await collectHistory(client, "acc_one", mailbox, 2);
    assert.equal(batch.failed, 1);
    assert.equal(batch.threads.length, 1);
    assert.equal(pages, 2);
  }
});

test("SQL fixture supports read-only planning, retries, rollback, scoped associations and inbox listing", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      ATTACH ':memory:' AS public;
      CREATE TABLE public.workspaces(id TEXT PRIMARY KEY,owner_user_id TEXT,name,created_at,updated_at);
      INSERT INTO public.workspaces(id,owner_user_id) VALUES ('10000000-0000-0000-0000-000000000001','owner'),('other','someone');
      CREATE TABLE public.connected_accounts(id INTEGER PRIMARY KEY,workspace_id,channel,provider,external_account_id,display_name,status,UNIQUE(provider,external_account_id));
      INSERT INTO public.connected_accounts VALUES
        (1,'10000000-0000-0000-0000-000000000001','email','google','acc_a','A','active'),
        (2,'other','email','google','acc_b','B','active');
      ALTER TABLE public.connected_accounts ADD COLUMN gmail_send INTEGER DEFAULT 0;
      CREATE TABLE public.contacts(id INTEGER PRIMARY KEY,workspace_id,connected_account_id,external_contact_id,email_address,display_name,UNIQUE(connected_account_id,external_contact_id));
      CREATE TABLE public.conversations(id INTEGER PRIMARY KEY,workspace_id,connected_account_id,external_conversation_id,contact_id,subject,is_unread,needs_reply,status DEFAULT 'open',is_priority DEFAULT 0,created_at,updated_at,UNIQUE(connected_account_id,external_conversation_id));
      CREATE TABLE public.messages(id INTEGER PRIMARY KEY,workspace_id,connected_account_id,external_message_id,conversation_id,body,sent_at,direction,status,created_at,send_request_id,send_attempt,send_started_at,error_code,UNIQUE(connected_account_id,external_message_id));
    `);
    let readOnly = false;
    let fail = false;
    async function query<Row>(
      sql: string,
      values: (string | number | boolean | null)[] = [],
    ) {
      if (sql.startsWith("BEGIN")) {
        readOnly = sql.includes("READ ONLY");
        sql = "BEGIN";
      }
      if (readOnly) assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
      if (sql.startsWith("SELECT pg_advisory"))
        return { rows: [], rowCount: 1 };
      if (fail && sql.includes("INSERT INTO public.messages"))
        throw Error("Injected failure.");
      const bindings = Object.fromEntries(
        values.map((v, i) => [
          "$" + (i + 1),
          typeof v === "boolean" ? Number(v) : v,
        ]),
      );
      const rows = db
        .prepare(sql.replace(/ FOR SHARE$/, ""))
        .all(bindings) as Row[];
      return { rows, rowCount: rows.length };
    }
    const thread = mapThread([email], email, mailbox);
    const run = (
      apply: boolean,
      workspace = "10000000-0000-0000-0000-000000000001",
      account = "acc_a",
    ) =>
      persistThread(
        { query } as Session,
        workspace,
        account,
        thread,
        apply,
        new Set(),
      );
    assert.equal((await run(false)).messages.planned, 1);
    fail = true;
    await assert.rejects(run(true));
    assert.deepEqual(
      (await query("SELECT * FROM public.conversations")).rows,
      [],
    );
    fail = false;
    await assert.rejects(run(true, "other", "acc_unassociated"));
    await assert.rejects(run(true, "missing"));
    assert.equal((await run(true)).messages.inserted, 1);
    db.exec(
      "UPDATE public.conversations SET is_priority=1,status='resolved',needs_reply=0",
    );
    assert.equal((await run(true)).messages.existing, 1);
    await assert.rejects(run(true, "other"));
    assert.equal((await run(true, "other", "acc_b")).messages.inserted, 1);
    const app = createApp(
      async (token) =>
        token === "fixture" ? { id: "owner", email: null } : null,
      workspaceStore(query),
      conversationStore(query),
      messageStore(query),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    let list;
    try {
      const response = await fetch(
        "http://127.0.0.1:" +
          address.port +
          "/api/workspaces/10000000-0000-0000-0000-000000000001/conversations",
        { headers: { Authorization: "Bearer fixture" } },
      );
      assert.equal(response.status, 200);
      list = await response.json();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    assert.equal(list.length, 1);
    assert.equal(list[0].status, "resolved");
    assert.equal(list[0].lastMessagePreview, "Plain text");
    assert.equal(list[0].lastMessageAt, raw.date);
  } finally {
    db.close();
  }
});
