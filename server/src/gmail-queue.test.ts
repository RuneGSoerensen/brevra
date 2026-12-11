import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { enqueue } from "./gmail-webhook.js";
import { processNext } from "./gmail-worker.js";
import { parseEmail } from "./integrations/unipile/email.js";

// Explicitly uses a fresh loopback-only fixture. Never load the application's .env.
test("PostgreSQL receipt, locking, crash recovery, retries and isolated Gmail persistence", async () => {
  const admin = new Pool({
    connectionString: "postgresql://postgres:fixture@127.0.0.1:55369/postgres",
  });
  const name = "webhook_fixture_" + Date.now();
  await admin.query("CREATE DATABASE " + name);
  const pool = new Pool({
    connectionString: "postgresql://postgres:fixture@127.0.0.1:55369/" + name,
  });
  const external = "acc_fixture";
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
      "20261211160000_gmail_webhook_events",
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
    await pool.query(
      "INSERT INTO connected_accounts(workspace_id,channel,provider,external_account_id,display_name,status) VALUES($1,'email','google',$2,'fixture','active')",
      [workspace, external],
    );
    const event = { id: "evt_fixture", account: external, email: "first" };
    process.env.UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID = external;
    process.env.UNIPILE_WEBHOOK_WORKSPACE_ID = owner;
    assert.equal(await enqueue(event, pool), false);
    process.env.UNIPILE_WEBHOOK_WORKSPACE_ID = workspace;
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
    process.env.UNIPILE_WEBHOOK_WORKSPACE_ID = owner;
    await processNext(pool, provider);
    assert.equal(
      (
        await pool.query(
          "SELECT status FROM gmail_webhook_events WHERE event_id='evt_invalid'",
        )
      ).rows[0].status,
      "failed",
    );
  } finally {
    await pool.end();
    await admin.query("DROP DATABASE " + name);
    await admin.end();
  }
});
