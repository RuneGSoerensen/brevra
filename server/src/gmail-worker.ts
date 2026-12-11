import { setTimeout as delay } from "node:timers/promises";
import { getDatabasePool } from "./db.js";
import { createUnipileClient } from "./integrations/unipile/client.js";
import { mapThread } from "./gmail-history.js";
import { persistThread } from "./gmail-store.js";

class InvalidEvent extends Error {}
export async function processNext(
  pool = getDatabasePool(),
  provider: Pick<
    ReturnType<typeof createUnipileClient>,
    "gmailIdentity" | "getEmail"
  > = createUnipileClient(),
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const {
      rows: [event],
    } =
      await db.query(`SELECT * FROM public.gmail_webhook_events WHERE status='pending'
   AND next_attempt_at<=now() ORDER BY next_attempt_at,received_at LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!event) {
      await db.query("COMMIT");
      return false;
    }
    await db.query("SAVEPOINT work");
    try {
      if (
        event.external_account_id !==
          process.env.UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID ||
        event.workspace_id !== process.env.UNIPILE_WEBHOOK_WORKSPACE_ID
      )
        throw new InvalidEvent();
      const target = await db.query(
        `SELECT id FROM public.connected_accounts WHERE id=$1 AND workspace_id=$2
    AND external_account_id=$3 AND provider='google' AND channel='email' AND status='active' FOR SHARE`,
        [
          event.connected_account_id,
          event.workspace_id,
          event.external_account_id,
        ],
      );
      if (!target.rowCount) throw new InvalidEvent();

      const mailbox = await provider.gmailIdentity(event.external_account_id);
      const email = await provider.getEmail(
        event.external_account_id,
        event.email_id,
      );
      const thread = mapThread([email], email, mailbox);
      await persistThread(
        db,
        event.workspace_id,
        event.external_account_id,
        thread,
        true,
        new Set(),
        event.connected_account_id,
      );
      await db.query(
        "UPDATE public.gmail_webhook_events SET status='processed',processed_at=now(),last_attempt_at=now(),attempts=attempts+1,error_class=NULL WHERE event_id=$1",
        [event.event_id],
      );
    } catch (error) {
      await db.query("ROLLBACK TO SAVEPOINT work");
      const permanent =
        error instanceof InvalidEvent ||
        (error instanceof Error &&
          /^(Invalid email response\.|Email identity mismatch\.|Reserved thread identifier\.)$/.test(
            error.message,
          ));
      await db.query(
        `UPDATE public.gmail_webhook_events SET status=CASE WHEN $2 OR attempts>=7 THEN 'failed' ELSE 'pending' END,
     attempts=attempts+1,last_attempt_at=now(),error_class=$3,next_attempt_at=now()+ interval '15 seconds' * power(2,least(attempts,7)) WHERE event_id=$1`,
        [
          event.event_id,
          permanent,
          permanent ? "invalid_event" : "processing_failure",
        ],
      );
    }
    await db.query("COMMIT");
    return true;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

async function main() {
  const pool = getDatabasePool();
  try {
    const [command, id] = process.argv.slice(2);
    if (command === "status") {
      console.table(
        (
          await pool.query(
            `SELECT status,count(*),min(next_attempt_at) FILTER(WHERE status='pending') AS next_due FROM public.gmail_webhook_events GROUP BY status`,
          )
        ).rows,
      );
      console.table(
        (
          await pool.query(
            "SELECT event_id,attempts,last_attempt_at,error_class FROM public.gmail_webhook_events WHERE status='failed' ORDER BY last_attempt_at DESC LIMIT 50",
          )
        ).rows,
      );
    } else if (command === "retry" && id) {
      console.log(
        "Events requeued:",
        (
          await pool.query(
            "UPDATE public.gmail_webhook_events SET status='pending',attempts=0,next_attempt_at=now(),error_class=NULL WHERE event_id=$1 AND status='failed'",
            [id],
          )
        ).rowCount,
      );
    } else if (command === "start") {
      if (
        !process.env.UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID ||
        !process.env.UNIPILE_WEBHOOK_WORKSPACE_ID
      )
        throw Error();
      createUnipileClient();
      let stopping = false;
      for (const signal of ["SIGINT", "SIGTERM"])
        process.once(signal, () => {
          stopping = true;
        });
      while (!stopping) {
        try {
          if (await processNext()) continue;
        } catch {
          console.error("Queue temporarily unavailable.");
        }
        await delay(3000);
      }
    } else throw Error();
  } finally {
    await pool.end();
  }
}
if (import.meta.main)
  main().catch(() => {
    console.error(
      "Worker command failed. Check configuration and queue availability.",
    );
    process.exitCode = 1;
  });
