import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { enqueue } from "./gmail-webhook.js";
import { processNext } from "./gmail-worker.js";
import { parseEmail } from "./integrations/unipile/email.js";
import { once } from "node:events";
import { createApp } from "./app.js";
import { workspaceStore } from "./workspaces.js";
import { enqueueAccount, gmailConnections } from "./gmail-connections.js";
import { createUnipileClient } from "./integrations/unipile/client.js";
import { conversationStore } from "./conversations.js";
import { loadContext } from "./ai/context.js";
import { draftStore } from "./ai/drafts.js";
import { aiRoute } from "./ai/route.js";

// Explicitly uses a fresh loopback-only fixture. Never load the application's .env.
async function fixture(
  run: (pool: Pool, owner: string, workspace: string) => Promise<void>,
) {
  const admin = new Pool({
    connectionString: "postgresql://postgres:fixture@127.0.0.1:55369/postgres",
  });
  const name = "webhook_fixture_" + Date.now();
  await admin.query("CREATE DATABASE " + name);
  const pool = new Pool({
    connectionString: "postgresql://postgres:fixture@127.0.0.1:55369/" + name,
  });
  try {
    for (const role of ["anon", "authenticated", "service_role"]) {
      if (
        !(await pool.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role]))
          .rowCount
      )
        await pool.query("CREATE ROLE " + role);
    }
    await pool.query(
      "CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid primary key)",
    );
    for (const name of [
      "20261201151557_initial_database_schema",
      "20261201163254_restrict_rls_auto_enable_execute",
      "20261212115845_gmail_webhook_events",
      "20261214120000_gmail_connections",
      "20261214160000_linkedin_integration",
      "20261214210000_persistent_ai_drafts",
    ]) {
      await pool.query(
        await readFile(
          new URL(
            "../../supabase/migrations/" + name + ".sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
    }
    const owner = (
      await pool.query(
        "INSERT INTO auth.users VALUES(gen_random_uuid()) RETURNING id",
      )
    ).rows[0].id;
    const workspace = (
      await pool.query(
        "INSERT INTO workspaces(owner_user_id,name) VALUES($1,'fixture') RETURNING id",
        [owner],
      )
    ).rows[0].id;
    await run(pool, owner, workspace);
  } finally {
    await pool.end();
    await admin.query("DROP DATABASE " + name);
    await admin.end();
  }
}

async function draftFixture(pool: Pool, owner: string, workspace: string) {
  const query = pool.query.bind(pool);
  async function thread(channel: string, provider: string, scope = workspace) {
    const { rows } = await pool.query(
      `WITH account AS (
           INSERT INTO connected_accounts(workspace_id,channel,provider,external_account_id,display_name,status)
           VALUES($1,$2,$3,gen_random_uuid(),'fixture','active') RETURNING id
         ), contact AS (
           INSERT INTO contacts(workspace_id,connected_account_id,external_contact_id)
           SELECT $1,id,'peer' FROM account RETURNING id,connected_account_id
         )
         INSERT INTO conversations(workspace_id,connected_account_id,contact_id,external_conversation_id)
         SELECT $1,connected_account_id,id,'thread' FROM contact RETURNING id`,
      [scope, channel, provider],
    );
    const row = await conversationStore(query).find(scope, owner, rows[0].id);
    assert(row);
    return row;
  }
  const gmail = await thread("email", "google");
  const linkedin = await thread("linkedin", "linkedin");
  const otherWorkspace = (
    await pool.query(
      "INSERT INTO workspaces(owner_user_id,name) VALUES($1,'other') RETURNING id",
      [owner],
    )
  ).rows[0].id;
  const other = await thread("email", "google", otherWorkspace);
  async function add(
    row: typeof gmail,
    body: string,
    status: string,
    minute = 1,
  ) {
    const { rows } = await pool.query(
      `INSERT INTO messages(workspace_id,conversation_id,connected_account_id,external_message_id,
           direction,body,status,sent_at,send_request_id,approved_at,recipient_address)
         SELECT workspace_id,id,connected_account_id,gen_random_uuid(),
           CASE WHEN $3='received' THEN 'incoming' ELSE 'outgoing' END,$2,$3,
           CASE WHEN $3 IN ('received','sent') THEN timestamptz '2026-01-01 UTC' + $4 * interval '1 minute' END,
           CASE WHEN $3 IN ('pending','failed') THEN gen_random_uuid() END,now(),'fixture@example.test'
         FROM conversations WHERE id=$1 RETURNING id`,
      [row.id, body, status, minute],
    );
    return rows[0].id;
  }
  return { query, gmail, linkedin, other, otherWorkspace, add };
}

test("persistent drafts, authorization, conflicts, freshness and dispatch association", () =>
  fixture(async (pool, owner, workspace) => {
    const { query, gmail, linkedin, other, otherWorkspace, add } =
      await draftFixture(pool, owner, workspace);
    const source = await add(gmail, "question", "received");
    const foreign = await add(linkedin, "other", "received");
    const store = draftStore(() => pool);
    let duringGeneration: (() => Promise<void>) | undefined;
    let calls = 0,
      fail = false;
    const app = createApp(
      async (token) => ({ id: token, email: null }),
      workspaceStore(query),
      conversationStore(query),
      undefined,
      undefined,
      aiRoute(
        async () => {
          calls++;
          if (fail) throw Error();
          await duringGeneration?.();
          return "suggestion";
        },
        (w, u, c) => loadContext(w, u, c, query),
        store,
      ),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      assert(address && typeof address !== "string");
      const port = address.port;
      async function request(
        path: string,
        status: number,
        body?: unknown,
        token = owner,
        c = gmail.id,
        w = workspace,
      ) {
        const res = await fetch(
          `http://127.0.0.1:${port}/api/workspaces/${w}/conversations/${c}/ai/${path}`,
          {
            method:
              body === undefined
                ? "GET"
                : path.startsWith("drafts/") && path.split("/").length === 2
                  ? "PATCH"
                  : "POST",
            headers: {
              "content-type": "application/json",
              ...(token ? { authorization: "Bearer " + token } : {}),
            },
            body: JSON.stringify(body),
          },
        );
        assert.equal(
          res.status,
          status,
          path + " expected " + status + " got " + res.status,
        );
        return res.json();
      }
      const preferences = { tone: "friendly", length: "short" } as const;
      await request("draft", 401, undefined, "");
      await request("draft", 404, undefined, crypto.randomUUID());
      await request("drafts/bad", 400, { text: "x", version: 1 });
      await request("generate", 404, {
        ...preferences,
        draftId: crypto.randomUUID(),
        version: 1,
      });
      assert.equal(calls, 0);
      const read = () => request("draft", 200);
      assert.equal(await read(), null);
      const original = await request("generate", 200, preferences);
      assert.deepEqual(await read(), original);
      assert.equal(original.basedOnMessageId, source);
      assert.equal(original.tone, preferences.tone);
      assert.equal(original.length, preferences.length);
      const path = "drafts/" + original.id;
      const edit = { text: "reviewed", version: 1 };
      await request(path, 404, edit, owner, linkedin.id);
      await request(path, 404, edit, owner, other.id, otherWorkspace);
      for (const text of [" ", "x".repeat(4001), false])
        await request(path, 400, { ...edit, text });
      await request(path, 400, { ...edit, status: "approved" });
      await request(path + "/approve", 400, { version: 1, approvedAt: "now" });
      await request("generate", 409, preferences);
      fail = true;
      await request("generate", 500, {
        ...preferences,
        draftId: original.id,
        version: 1,
      });
      fail = false;
      assert.deepEqual(await read(), original);
      const scope = { workspace, owner, conversation: gmail.id };
      const context = await loadContext(workspace, owner, gmail, query);
      assert(context);
      const replace = {
        kind: "replace",
        context,
        preferences,
        text: "new",
        expected: original,
      } as const;
      await pool.query(
        "ALTER TABLE ai_drafts ADD CONSTRAINT fixture_failure CHECK(text<>'reject')",
      );
      await assert.rejects(store(scope, { ...replace, text: "reject" }), {
        code: "23514",
      });
      assert.deepEqual(await read(), original);
      // The provider waits for another HTTP request to commit. Holding a lock
      // through generation would prevent the concurrent writer from completing.
      duringGeneration = async () => {
        await request(path, 200, edit);
      };
      await request("generate", 409, {
        ...preferences,
        draftId: original.id,
        version: 1,
      });
      const edited = await read();
      assert.equal(edited.version, 2);
      assert(edited.editedAt);
      await request(path, 409, edit);
      await request(path + "/approve", 409, { version: 1 });
      await assert.rejects(store(scope, replace), { status: 409 });
      duringGeneration = async () => {
        await request(path + "/approve", 200, { version: 2 });
      };
      await request("generate", 409, {
        ...preferences,
        draftId: original.id,
        version: 2,
      });
      duringGeneration = undefined;
      const approved = await read();
      assert.equal(approved.status, "approved");
      assert.equal(approved.text, "reviewed");
      assert(approved.approvedAt);
      assert.deepEqual(
        await request(path + "/approve", 200, { version: 3 }),
        approved,
      );
      await assert.rejects(store(scope, { ...replace, expected: edited }), {
        status: 409,
      });
      assert.equal(
        (
          await pool.query("SELECT id FROM messages WHERE conversation_id=$1", [
            gmail.id,
          ])
        ).rowCount,
        1,
      );
      const revised = await request(path, 200, {
        text: "revision",
        version: 3,
      });
      assert.equal(revised.approvedAt, null);
      assert.equal(revised.status, "available");
      const attempts = await Promise.allSettled(
        [1, 2].map(() => store(scope, { ...replace, expected: revised })),
      );
      assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
      assert.equal(
        (
          await pool.query("SELECT status FROM ai_drafts WHERE id=$1", [
            original.id,
          ])
        ).rows[0].status,
        "ignored",
      );
      await request(path, 409, edit);
      const fresh = await read();
      const second = "drafts/" + fresh.id;
      await request(second + "/approve", 200, { version: 1 });
      await add(gmail, "reply", "sent", 2);
      assert.equal((await read()).outdated, true);
      await request(second + "/approve", 409, { version: 2 });
      const next = await request("generate", 200, {
        ...preferences,
        draftId: fresh.id,
        version: 2,
      });
      assert.equal(next.outdated, false);
      await add(gmail, "new", "received", 3);
      const third = "drafts/" + next.id;
      await request(third + "/approve", 409, { version: 1 });
      assert.equal((await read()).outdated, true);
      await request(third + "/discard", 200, { version: 1 });
      assert.equal(await read(), null);
      await request(third, 409, edit);
      const last = await request("generate", 200, preferences);
      await request("drafts/" + last.id + "/approve", 200, { version: 1 });
      const insert =
        "INSERT INTO ai_drafts(workspace_id,conversation_id,based_on_message_id,text,tone,length) VALUES($1,$2,$3,'x','friendly','short')";
      await assert.rejects(pool.query(insert, [workspace, gmail.id, source]), {
        code: "23505",
      });
      await pool.query(
        `INSERT INTO messages(workspace_id,conversation_id,connected_account_id,ai_draft_id,direction,body,status,sent_at,send_request_id,approved_at,recipient_address)
VALUES($1,$2,$3,$4,'outgoing','fixture','sent',now(),gen_random_uuid(),now(),'fixture@example.test')`,
        [workspace, gmail.id, gmail.connectedAccountId, last.id],
      );
      assert.equal(await read(), null);
      await request("drafts/" + last.id, 409, { ...edit, version: 2 });
      await assert.rejects(pool.query(insert, [workspace, gmail.id, foreign]), {
        code: "23503",
      });
      await pool.query(insert, [workspace, gmail.id, source]);
      assert.equal((await read()).outdated, true);
    } finally {
      server.close();
    }
  }));

test("AI context scopes history, orders by platform time and preserves the latest incoming", () =>
  fixture(async (pool, owner, workspace) => {
    const { query, gmail, linkedin, other, otherWorkspace, add } =
      await draftFixture(pool, owner, workspace);
    const read = () => loadContext(workspace, owner, gmail, query);
    await add(other, "unrelated", "received");
    await add(linkedin, "LinkedIn only", "received");
    await add(gmail, "pending", "pending");
    await add(gmail, "failed", "failed");
    await add(gmail, "  \n ", "received", 40);
    await add(gmail, "sent", "sent", 3);
    assert.equal(await read(), null);
    const a = await add(gmail, "a", "received", 2);
    const b = await add(gmail, "b", "received", 2);
    await add(gmail, "old", "received");
    const expected = a < b ? ["a", "b"] : ["b", "a"];
    const context = await read();
    assert(context);
    assert.equal(context.basedOnMessageId, a < b ? b : a);
    const texts = (input: string) =>
      JSON.parse(input).messages.map((m: { text: string }) => m.text);
    assert.deepEqual(texts(context.input), ["old", ...expected, "sent"]);
    assert.deepEqual(
      texts((await loadContext(workspace, owner, linkedin, query))!.input),
      ["LinkedIn only"],
    );
    assert.equal(await loadContext(otherWorkspace, owner, gmail, query), null);
    assert.equal(
      await loadContext(workspace, crypto.randomUUID(), gmail, query),
      null,
    );
    assert.equal(
      await loadContext(
        workspace,
        owner,
        { ...gmail, connectedAccountId: linkedin.connectedAccountId },
        query,
      ),
      null,
    );
    for (let i = 4; i <= 25; i++) await add(gmail, String(i), "sent", i);
    const recent = await read();
    assert(recent);
    assert.equal(recent.basedOnMessageId, context.basedOnMessageId);
    assert.deepEqual(texts(recent.input), [
      expected[1],
      ...Array.from({ length: 19 }, (_, i) => String(i + 7)),
    ]);
  }));

test("LinkedIn connection, Classic history, live delivery, channel filtering and reconnect", () =>
  fixture(async (pool, owner, workspace) => {
    const account = "acc_person";
    const chat = {
      object: "Chat",
      id: "chat/",
      provider: "linkedin",
      type: "1to1",
      is_1to1: true,
      is_group: false,
      is_channel: false,
      user_id: "peer",
      name: "Test Peer",
      unread_count: 1,
    };
    const first = {
      object: "Message",
      id: "one",
      provider: "linkedin",
      chat_id: chat.id,
      sender_id: "peer",
      is_sender: false,
      text: "First",
      timestamp: "2026-12-01T10:00:00Z",
    };
    let health = "running";
    const links: {
      state: string;
      providers?: string[];
      account_id?: string;
      config: unknown;
      redirect_uri: string;
    }[] = [];
    const client = createUnipileClient(
      {
        UNIPILE_API_KEY: "fixture",
        UNIPILE_BASE_URL: "https://api.unipile.com/v2",
        UNIPILE_CALLBACK_ORIGIN: "https://callback.test",
        BREVRA_FRONTEND_ORIGIN: "http://localhost:5173",
      },
      async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path === "/v2/auth/link") {
          links.push(JSON.parse(String(init?.body)));
          return Response.json({
            object: "HostedAuthLink",
            link: "https://auth.unipile.com/fixture",
          });
        }
        if (path === "/v2/accounts/acc_person")
          return Response.json({
            object: "Account",
            provider: "linkedin",
            user_id: "self",
            id: account,
            name: "Test Person",
            status: health,
            is_locked: false,
            metadata: { products_connection_status: { classic: health } },
          });
        if (path.endsWith("/inboxes/CLASSIC/chats"))
          return Response.json({ data: [chat] });
        if (path.endsWith("/chats/chat%2F")) return Response.json(chat);
        if (path.endsWith("/messages")) return Response.json({ data: [first] });
        if (path.endsWith("/messages/one")) return Response.json(first);
        if (path.endsWith("/messages/two"))
          return Response.json({
            ...first,
            id: "two",
            sender_id: "self",
            is_sender: true,
            text: "Second",
            timestamp: "2026-12-02T10:00:00Z",
          });
        throw Error("Unexpected request");
      },
    );
    const store = gmailConnections(
      () => pool,
      () => client,
    );
    const app = createApp(
      async (token) =>
        token === "fixture" ? { id: owner, email: null } : null,
      workspaceStore((sql, values) => pool.query(sql, values)),
      conversationStore((sql, values) => pool.query(sql, values)),
      undefined,
      store,
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    const request = (path: string, method = "GET") =>
      fetch(
        "http://127.0.0.1:" +
          address.port +
          "/api/workspaces/" +
          workspace +
          path,
        { method, headers: { authorization: "Bearer fixture" } },
      );
    const work = () => processNext(pool, client);
    try {
      const response = await request("/accounts/linkedin/connect", "POST");
      assert.equal(response.status, 201);
      const { connectionId } = await response.json();
      const link = links[0];
      assert.deepEqual(link.providers, ["linkedin"]);
      assert.deepEqual(link.config, {
        linkedin: { products: ["classic"], allow_product_selection: false },
      });
      assert.equal(
        link.redirect_uri,
        "https://callback.test/api/webhooks/unipile/return/linkedin",
      );
      const event = {
        id: "evt_new",
        account,
        type: "new",
        provider: "linkedin",
        state: link.state,
      } as const;
      await enqueueAccount({ ...event, provider: "google" }, pool);
      assert.equal(await work(), false);
      await Promise.all([
        enqueueAccount(event, pool),
        enqueueAccount(event, pool),
      ]);
      await work();
      assert.equal(
        (await store.status(workspace, owner, connectionId)).status,
        "connected",
      );
      const [row] = await store.list(workspace, owner);
      assert.equal(row.displayName, "Test Person");
      assert.equal(row.sync, "importing");
      const delivery = {
        id: "evt_one",
        account,
        chat: chat.id,
        message: "one",
      };
      assert.equal(
        await enqueue({ ...delivery, account: "acc_unknown" }, pool),
        false,
      );
      assert.equal(
        await enqueue({ id: "evt_mail", account, email: "one" }, pool),
        false,
      );
      await enqueue(delivery, pool);
      await Promise.all([work(), work()]);
      assert.equal((await store.list(workspace, owner))[0].sync, "ready");
      await enqueue(delivery, pool);
      assert.equal(await work(), false);
      await enqueue({ ...delivery, id: "evt_two", message: "two" }, pool);
      await work();
      assert.deepEqual(
        (
          await pool.query(
            "SELECT external_contact_id,email_address FROM contacts",
          )
        ).rows,
        [{ external_contact_id: "peer", email_address: null }],
      );
      assert.deepEqual(
        (
          await pool.query(
            "SELECT direction,status FROM messages ORDER BY sent_at",
          )
        ).rows,
        [
          { direction: "incoming", status: "received" },
          { direction: "outgoing", status: "sent" },
        ],
      );
      await pool.query(
        `WITH a AS (
        INSERT INTO connected_accounts(workspace_id,channel,provider,external_account_id,display_name,status)
        VALUES($1,'email','google','acc_mail','Gmail','active') RETURNING id
      ), t AS (
        INSERT INTO contacts(workspace_id,connected_account_id,external_contact_id)
        SELECT $1,id,'peer' FROM a RETURNING id,connected_account_id
      ) INSERT INTO conversations(workspace_id,connected_account_id,contact_id,external_conversation_id)
        SELECT $1,connected_account_id,id,'chat/' FROM t`,
        [workspace],
      );
      assert.equal((await (await request("/conversations")).json()).length, 2);
      const filtered = await (
        await request("/conversations?limit=1&channel=linkedin")
      ).json();
      assert.equal(filtered.length, 1);
      assert.equal(filtered[0].channel, "linkedin");
      assert.equal(filtered[0].lastMessagePreview, "Second");
      assert.equal((await request("/conversations?channel=other")).status, 400);
      health = "disconnected";
      await enqueueAccount(
        { ...event, id: "evt_refresh", type: "refresh" },
        pool,
      );
      await work();
      assert.equal(
        (await store.list(workspace, owner))[0].status,
        "reauth_required",
      );
      assert.equal(
        (await request("/accounts/" + row.id + "/reconnect", "POST")).status,
        201,
      );
      assert.equal(links[1].account_id, account);
      assert.equal(links[1].providers, undefined);
      assert.deepEqual(links[1].config, link.config);
      health = "running";
      await enqueueAccount(
        {
          ...event,
          id: "evt_reconnect",
          type: "reconnect",
          state: links[1].state,
        },
        pool,
      );
      await work();
      await work();
      assert.equal((await store.list(workspace, owner))[0].status, "active");
      assert.equal((await pool.query("SELECT * FROM messages")).rowCount, 2);
    } finally {
      server.close();
    }
  }));

test("PostgreSQL receipt, locking, crash recovery, retries and isolated Gmail persistence", () =>
  fixture(async (pool, owner, workspace) => {
    const external = "acc_fixture";
    await pool.query(
      "INSERT INTO connected_accounts(workspace_id,channel,provider,external_account_id,display_name,status) VALUES($1,'email','google',$2,'Gmail','active')",
      [workspace, external],
    );
    const event = { id: "evt_fixture", account: external, email: "first" };
    process.env.UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID = external;
    process.env.UNIPILE_WEBHOOK_WORKSPACE_ID = owner;
    assert.equal(
      await enqueue({ ...event, account: "acc_unknown" }, pool),
      false,
    );
    await Promise.all([enqueue(event, pool), enqueue(event, pool)]);
    assert.equal(
      (await pool.query("SELECT * FROM gmail_webhook_events")).rowCount,
      1,
    );
    // Dropping a claimant connection releases its transaction lock.
    const interrupted = await pool.connect();
    await interrupted.query("BEGIN");
    await interrupted.query("SELECT * FROM gmail_webhook_events FOR UPDATE");
    interrupted.release(true);
    let broken = true;
    const provider = {
      linkedin: createUnipileClient(
        {
          UNIPILE_API_KEY: "fixture",
          UNIPILE_BASE_URL: "https://api.unipile.com/v2",
        },
        async () => {
          throw Error("Unexpected request");
        },
      ).linkedin,
      gmailAccount: async () => ({
        status: "active",
        mailbox: "owner@example.test",
      }),
      listEmails: async () => ({ emails: [], cursor: undefined }),
      getThread: async () => [],
      gmailIdentity: async () => "owner@example.test",
      getEmail: async (_: string, id: string) => {
        if (broken) throw Error("Provider timed out.");
        return parseEmail({
          object: "Email",
          id,
          thread_id: "thread",
          date:
            id === "first" ? "2025-01-02T00:00:00Z" : "2025-01-01T00:00:00Z",
          folders: id === "first" ? ["INBOX"] : ["SENT"],
          is_unread: true,
          subject: "fixture",
          body_plain: "fixture",
          snippet: "",
          from: [{ email: "peer@example.test" }],
          to: [{ email: "peer@example.test" }],
          cc: [],
          bcc: [],
        });
      },
    };
    await processNext(pool, provider);
    assert.equal(
      (await pool.query("SELECT attempts FROM gmail_webhook_events")).rows[0]
        .attempts,
      1,
    );
    assert.equal(await processNext(pool, provider), false);
    await pool.query("UPDATE gmail_webhook_events SET next_attempt_at=now()");
    broken = false;
    assert.deepEqual(
      (
        await Promise.all([
          processNext(pool, provider),
          processNext(pool, provider),
        ])
      ).sort(),
      [false, true],
    );
    await pool.query(
      "UPDATE conversations SET status='resolved',needs_reply=false",
    );
    assert.equal(
      (await pool.query("SELECT display_name FROM connected_accounts")).rows[0]
        .display_name,
      "owner@example.test",
    );
    await enqueue({ ...event, id: "evt_folder" }, pool);
    await enqueue({ ...event, id: "evt_earlier", email: "second" }, pool);
    await Promise.all([
      processNext(pool, provider),
      processNext(pool, provider),
    ]);
    assert.deepEqual(
      (
        await pool.query("SELECT direction FROM messages ORDER BY sent_at")
      ).rows.map((r) => r.direction),
      ["outgoing", "incoming"],
    );
    assert.deepEqual(
      (await pool.query("SELECT status,needs_reply FROM conversations")).rows,
      [{ status: "resolved", needs_reply: false }],
    );
    await enqueue({ ...event, id: "evt_invalid" }, pool);
    await pool.query("UPDATE connected_accounts SET status='disconnected'");
    assert.equal(await enqueue(event, pool), false);
    await processNext(pool, provider);
    assert.equal(
      (
        await pool.query(
          "SELECT status FROM gmail_webhook_events WHERE event_id='evt_invalid'",
        )
      ).rows[0].status,
      "failed",
    );
  }));

test("incomplete Google consent can only be finished by the original owner for the signed mailbox", () =>
  fixture(async (pool, owner, workspace) => {
    let granted = false;
    const links: {
      state: string;
      account_id?: string;
      providers?: string[];
    }[] = [];
    const provider = createUnipileClient(
      {
        UNIPILE_API_KEY: "fixture",
        UNIPILE_BASE_URL: "https://api.unipile.com/v2",
        BREVRA_FRONTEND_ORIGIN: "http://localhost:5173",
        UNIPILE_CALLBACK_ORIGIN: "https://example.test",
      },
      async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path === "/v2/auth/link") {
          links.push(JSON.parse(String(init?.body)));
          return Response.json({
            object: "HostedAuthLink",
            link: "https://auth.unipile.com/fixture",
          });
        }
        assert.equal(path, "/v2/accounts/acc_retry");
        return Response.json({
          object: "Account",
          provider: "google",
          id: "acc_retry",
          name: "retry@example.test",
          status: "running",
          is_locked: false,
          metadata: {},
          oauth_scope: granted
            ? "openid email https://www.googleapis.com/auth/gmail.readonly"
            : "openid email",
        });
      },
    );
    const store = gmailConnections(
      () => pool,
      () => provider,
    );
    const first = await store.start(workspace, owner);
    const id = first.connectionId!;
    const account = "acc_retry";
    assert.deepEqual(await store.recoveries(workspace, owner), []);
    assert.equal(
      (await store.start(workspace, owner, undefined, id)).error,
      404,
    );
    await enqueueAccount(
      { type: "new", account, state: links[0].state, id: "evt_add" },
      pool,
    );
    await processNext(pool, provider);
    assert.deepEqual(await store.list(workspace, owner), []);
    assert.deepEqual(await store.recoveries(workspace, owner), [
      { id, displayName: "retry@example.test" },
    ]);
    const other = (
      await pool.query(
        "INSERT INTO workspaces(owner_user_id,name) VALUES($1,'other') RETURNING id",
        [owner],
      )
    ).rows[0].id;
    assert.deepEqual(await store.recoveries(other, owner), []);
    assert.equal((await store.start(other, owner, undefined, id)).error, 404);
    assert.equal(
      (await store.start(workspace, other, undefined, id)).error,
      404,
    );
    const retry = await store.start(workspace, owner, undefined, id);
    assert.equal(links[1].account_id, account);
    assert.equal(links[1].providers, undefined);
    assert.notEqual(links[1].state, links[0].state);
    const event = {
      type: "reconnect" as const,
      id: "evt_retry",
      account,
      state: links[1].state,
    };
    await enqueueAccount({ ...event, account: "acc_other" }, pool);
    await enqueueAccount({ ...event, type: "new" }, pool);
    assert.equal(await processNext(pool, provider), false);
    granted = true;
    await Promise.all([
      enqueueAccount(event, pool),
      enqueueAccount(event, pool),
    ]);
    await processNext(pool, provider);
    assert.equal(
      (await store.status(workspace, owner, retry.connectionId!)).status,
      "connected",
    );
    const accounts = await store.list(workspace, owner);
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0].sync, "importing");
    assert.deepEqual(await store.recoveries(workspace, owner), []);
    assert.equal(
      (await store.start(workspace, owner, undefined, id)).error,
      404,
    );
  }));

test("workspace routes, one-time verification, bounded imports and lifecycle isolation", () =>
  fixture(async (pool, owner, workspace) => {
    const other = (
      await pool.query(
        "INSERT INTO auth.users VALUES(gen_random_uuid()) RETURNING id",
      )
    ).rows[0].id;
    const second = (
      await pool.query(
        "INSERT INTO workspaces(owner_user_id,name) VALUES($1,'second') RETURNING id",
        [other],
      )
    ).rows[0].id;
    const rights = await pool.query(
      "SELECT relrowsecurity,has_table_privilege('authenticated',oid,'select') AS readable FROM pg_class WHERE relname='gmail_connections'",
    );
    assert.deepEqual(rights.rows, [{ relrowsecurity: true, readable: false }]);
    const links: { state: string; account_id?: string }[] = [];
    let health = "running";
    let partial = true;
    const email = {
      object: "Email",
      id: "same",
      thread_id: "same",
      date: "2026-01-05T00:00:00Z",
      folders: ["INBOX"],
      is_unread: true,
      subject: "subject",
      body_plain: "fixture",
      snippet: "",
      from: [{ email: "peer@example.test" }],
      to: [],
      cc: [],
      bcc: [],
    };
    const provider = createUnipileClient(
      {
        UNIPILE_API_KEY: "fixture",
        UNIPILE_BASE_URL: "https://api.unipile.com/v2",
        BREVRA_FRONTEND_ORIGIN: "http://localhost:5173",
        UNIPILE_CALLBACK_ORIGIN: "https://example.test",
      },
      async (input, init) => {
        const { pathname, searchParams } = new URL(String(input));
        if (pathname === "/v2/auth/link") {
          links.push(JSON.parse(String(init?.body)));
          return Response.json({
            object: "HostedAuthLink",
            link: "https://auth.unipile.com/session",
          });
        }
        if (pathname.startsWith("/v2/accounts/")) {
          const id = pathname.split("/").pop();
          return Response.json({
            object: "Account",
            provider: "google",
            id,
            name: id + "@example.test",
            status: "degraded",
            is_locked: false,
            metadata: { products_connection_status: { gmail: health } },
          });
        }
        if (pathname.endsWith("/emails/same")) return Response.json(email);
        if (pathname.endsWith("/emails") && searchParams.get("limit") === "20")
          return Response.json({
            data: partial
              ? [email, { ...email, id: "bad", thread_id: "bad" }]
              : [email],
          });
        if (pathname.endsWith("/threads/same"))
          return Response.json({
            object: "Thread",
            id: "same",
            emails: [email],
          });
        throw Error("Unexpected request or simulated partial failure");
      },
    );
    const store = gmailConnections(
      () => pool,
      () => provider,
    );
    const app = createApp(
      async (token) =>
        token === "fixture" ? { id: owner, email: null } : null,
      workspaceStore((sql, values) => pool.query(sql, values)),
      undefined,
      undefined,
      store,
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    const request = (
      path: string,
      method = "GET",
      id = workspace,
      token = "fixture",
      body?: string,
    ) =>
      fetch(
        "http://127.0.0.1:" +
          address.port +
          "/api/workspaces/" +
          id +
          "/accounts" +
          path,
        {
          method,
          headers: token ? { authorization: "Bearer " + token } : {},
          body,
        },
      );
    const work = () => processNext(pool, provider);
    const add = (account: string, state?: string) =>
      enqueueAccount(
        { id: "evt_" + account, account, type: "new", state },
        pool,
      );
    try {
      assert.equal(
        (await request("/connect", "POST", workspace, "")).status,
        401,
      );
      assert.equal((await request("/connect", "POST", "bad")).status, 400);
      assert.equal((await request("/connect", "POST", second)).status, 404);
      assert.equal(
        (
          await request(
            "/connect",
            "POST",
            workspace,
            "fixture",
            '{"account_id":"acc_other"}',
          )
        ).status,
        400,
      );
      assert.equal(
        (await request("/connect?redirect=evil", "POST")).status,
        400,
      );
      assert.equal((await request("/connections/bad")).status, 400);
      assert.equal((await request("/recoveries", "GET", second)).status, 404);
      assert.deepEqual(await (await request("/recoveries")).json(), []);
      assert.equal(
        (await request("/connections/bad/retry", "POST")).status,
        400,
      );
      assert.equal(
        (await request("/connections/" + owner + "/retry", "POST")).status,
        404,
      );
      assert.equal(
        (await request("/" + owner + "/reconnect", "POST")).status,
        404,
      );
      assert.equal(links.length, 0);
      const response = await request("/connect", "POST");
      assert.equal(response.status, 201);
      const { connectionId } = await response.json();
      const progress = async () =>
        (await (await request("/connections/" + connectionId)).json()).status;
      assert.equal(await progress(), "pending");
      assert.equal(await store.status(second, other, connectionId), undefined);
      const state = links[0].state;
      assert.equal(state.length, 43);
      await add("acc_fake");
      await add("acc_fake", "z".repeat(43));
      await enqueueAccount(
        { id: "evt_wrong", type: "reconnect", account: "acc_a", state },
        pool,
      );
      assert.equal(await work(), false);
      assert.equal(
        await enqueue(
          { id: "evt_early", account: "acc_a", email: "same" },
          pool,
        ),
        false,
      );
      await Promise.all([add("acc_a", state), add("acc_a", state)]);
      assert.equal(await progress(), "verifying");
      await add("acc_fake", state);
      // Force the last write to fail: no partially linked account can commit.
      await pool.query(
        "ALTER TABLE gmail_webhook_events ADD CONSTRAINT injected CHECK(event_type<>'initial')",
      );
      await work();
      assert.equal(await progress(), "verifying");
      assert.deepEqual(await store.list(workspace, owner), []);
      await pool.query(
        "ALTER TABLE gmail_webhook_events DROP CONSTRAINT injected; UPDATE gmail_webhook_events SET next_attempt_at=now()",
      );
      await work();
      assert.equal(await progress(), "connected");
      await add("acc_fake", state);
      const [first] = await (await request("")).json();
      assert.deepEqual(first, {
        id: first.id,
        displayName: "acc_a@example.test",
        provider: "google",
        status: "active",
        sync: "importing",
      });
      assert.equal(
        (
          await pool.query(
            "SELECT * FROM gmail_webhook_events WHERE event_type='initial'",
          )
        ).rowCount,
        1,
      );
      await enqueue({ id: "evt_live", account: "acc_a", email: "same" }, pool);
      await Promise.all([work(), work()]);
      assert.equal((await pool.query("SELECT * FROM messages")).rowCount, 1);
      assert.equal((await store.list(workspace, owner))[0].sync, "importing");
      partial = false;
      await pool.query(
        "UPDATE conversations SET is_priority=true,is_unread=false; UPDATE gmail_webhook_events SET next_attempt_at=now()",
      );
      await work();
      assert.equal((await store.list(workspace, owner))[0].sync, "ready");
      assert.deepEqual(
        (await pool.query("SELECT is_priority,is_unread FROM conversations"))
          .rows,
        [{ is_priority: true, is_unread: false }],
      );

      for (const [w, user, account] of [
        [workspace, owner, "acc_b"],
        [second, other, "acc_c"],
        [second, other, "acc_a"],
      ]) {
        const session = await store.start(w, user);
        assert.ok(session.connectionId);
        await enqueueAccount(
          {
            type: "new",
            id: "evt_link_" + w + account,
            account,
            state: links.at(-1)!.state,
          },
          pool,
        );
        await work();
        const conflict = w === second && account === "acc_a";
        assert.equal(
          (await store.status(w, user, session.connectionId)).status,
          conflict ? "failed" : "connected",
        );
        if (!conflict) await work();
      }
      assert.equal((await store.list(workspace, owner)).length, 2);
      assert.deepEqual(
        (await store.list(second, other)).map((a) => a.displayName),
        ["acc_c@example.test"],
      );
      assert.equal((await request("", "GET", second)).status, 404);
      for (const account of ["acc_a", "acc_b", "acc_c"])
        await enqueue(
          { id: "evt_mail_" + account, account, email: "same" },
          pool,
        );
      await Promise.all([work(), work(), work()]);
      assert.deepEqual(
        (
          await pool.query(
            "SELECT a.external_account_id,m.workspace_id FROM messages m JOIN connected_accounts a ON m.connected_account_id=a.id ORDER BY 1",
          )
        ).rows.map((r) => [r.external_account_id, r.workspace_id]),
        [
          ["acc_a", workspace],
          ["acc_b", workspace],
          ["acc_c", second],
        ],
      );
      health = "disconnected";
      const refresh = {
        type: "refresh",
        id: "evt_refresh",
        account: "acc_a",
      } as const;
      await Promise.all([
        enqueueAccount(refresh, pool),
        enqueueAccount(refresh, pool),
      ]);
      await work();
      assert.equal(await work(), false);
      assert.equal(
        (await store.list(workspace, owner))[0].status,
        "reauth_required",
      );
      assert.equal((await store.start(second, other, first.id)).error, 404);
      const reconnect = await request("/" + first.id + "/reconnect", "POST");
      assert.equal(reconnect.status, 201);
      const link = links.at(-1)!;
      assert.equal(link.account_id, "acc_a");
      const event = {
        type: "reconnect",
        id: "evt_reconnect",
        state: link.state,
        account: "acc_a",
      } as const;
      await enqueueAccount({ ...event, account: "acc_b" }, pool);
      assert.equal(await work(), false);
      health = "running";
      await enqueueAccount(event, pool);
      await work();
      await work();
      assert.deepEqual((await store.list(workspace, owner))[0], {
        ...first,
        sync: "ready",
      });
      assert.equal((await pool.query("SELECT * FROM messages")).rowCount, 3);
      await enqueueAccount(
        { type: "remove", id: "evt_remove", account: "acc_a" },
        pool,
      );
      await work();
      assert.equal(
        (await store.list(workspace, owner))[0].status,
        "disconnected",
      );
      assert.equal((await pool.query("SELECT * FROM messages")).rowCount, 3);
      const expired = await store.start(workspace, owner);
      await pool.query(
        "UPDATE gmail_connections SET created_at=now()-interval '11 minutes',expires_at=now()-interval '1 minute' WHERE id=$1",
        [expired.connectionId],
      );
      await add("acc_late", links.at(-1)!.state);
      assert.equal(
        (await store.status(workspace, owner, expired.connectionId!)).status,
        "expired",
      );
      assert.equal(await work(), false);
      const attempts = await Promise.all(
        Array.from({ length: 5 }, () => store.start(workspace, owner)),
      );
      assert.equal(attempts.filter((a) => a.error === 429).length, 3);
      assert.equal(new Set(links.map((l) => l.state)).size, links.length);
      await add("acc_moved", links.at(-1)!.state);
      await pool.query("UPDATE workspaces SET owner_user_id=$1 WHERE id=$2", [
        other,
        workspace,
      ]);
      await work();
      assert.equal(
        (
          await pool.query(
            "SELECT * FROM connected_accounts WHERE external_account_id='acc_moved'",
          )
        ).rowCount,
        0,
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }));
