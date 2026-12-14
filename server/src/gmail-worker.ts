import { setTimeout as delay } from "node:timers/promises";
import { getDatabasePool } from "./db.js";
import {
  createUnipileClient,
  InvalidMailbox,
} from "./integrations/unipile/client.js";
import { collectHistory, mapThread } from "./gmail-history.js";
import { inspectTarget, persistThread } from "./gmail-store.js";
import type { PoolClient } from "pg";

class InvalidEvent extends Error {}
type Provider = Pick<
  ReturnType<typeof createUnipileClient>,
  "gmailIdentity" | "gmailAccount" | "getEmail" | "listEmails" | "getThread"
>;
type Job = {
  event_id: string;
  external_account_id: string;
  workspace_id: string;
  attempts: number;
} & (
  | { event_type: "verify"; connection_id: string }
  | {
      event_type: "initial";
      connection_id: string;
      connected_account_id: string;
    }
  | { event_type: "refresh" | "remove"; connected_account_id: string }
  | { event_type: "email.new"; connected_account_id: string; email_id: string }
);

async function complete(
  db: PoolClient,
  job: Extract<Job, { event_type: "verify" }>,
  provider: Provider,
) {
  const {
    workspace_id: workspace,
    external_account_id: external,
    connection_id: id,
  } = job;
  const { mailbox, status } = await provider.gmailAccount(external);
  if (status === "ineligible") throw new InvalidEvent();
  if (status !== "active") throw Error("Gmail unavailable.");
  const {
    rows: [session],
  } = await db.query(
    `SELECT c.kind,c.account_id FROM public.gmail_connections c
     JOIN public.workspaces w ON w.id=c.workspace_id AND w.owner_user_id=c.user_id
     WHERE c.id=$1 AND c.workspace_id=$2 AND c.status='verifying'
     FOR UPDATE OF c FOR SHARE OF w`,
    [id, workspace],
  );
  if (!session) throw new InvalidEvent();
  const result =
    session.kind === "new"
      ? await db.query(
          `INSERT INTO public.connected_accounts
          (workspace_id,channel,provider,external_account_id,display_name,status)
         VALUES ($1,'email','google',$2,$3,'active')
         ON CONFLICT (provider,external_account_id) DO NOTHING RETURNING id`,
          [workspace, external, mailbox],
        )
      : await db.query(
          `UPDATE public.connected_accounts SET status='active',display_name=$3
         WHERE workspace_id=$1 AND external_account_id=$2 AND id=$4
         AND provider='google' AND channel='email' AND status<>'disconnected' RETURNING id`,
          [workspace, external, mailbox, session.account_id],
        );
  if (!result.rowCount) throw new InvalidEvent();
  const account = result.rows[0].id;
  await db.query(
    "UPDATE public.gmail_connections SET status='connected',account_id=$2 WHERE id=$1",
    [id, account],
  );
  await db.query(
    `INSERT INTO public.gmail_webhook_events
       (event_id,event_type,external_account_id,workspace_id,connected_account_id,connection_id)
     VALUES ($1,'initial',$2,$3,$4,$5)`,
    ["initial:" + id, external, workspace, account, id],
  );
}

async function processDelivery(
  db: PoolClient,
  job: Exclude<Job, { event_type: "initial" }>,
  provider: Provider,
) {
  if (job.event_type === "verify") return complete(db, job, provider);
  const {
    workspace_id: workspace,
    external_account_id: external,
    connected_account_id: account,
  } = job;
  const {
    rows: [target],
  } = await db.query(
    `SELECT status,display_name FROM public.connected_accounts WHERE id=$1 AND workspace_id=$2
     AND external_account_id=$3 AND provider='google' AND channel='email'
     ${job.event_type === "email.new" ? "" : "FOR UPDATE"}`,
    [account, workspace, external],
  );
  if (!target || target.status === "disconnected") throw new InvalidEvent();
  if (job.event_type !== "email.new") {
    const status =
      job.event_type === "remove"
        ? "disconnected"
        : (await provider.gmailAccount(external)).status;
    await db.query(
      "UPDATE public.connected_accounts SET status=$2 WHERE id=$1",
      [account, status === "ineligible" ? "reauth_required" : status],
    );
    return;
  }
  if (target.status !== "active") throw Error("Gmail unavailable.");
  const mailbox = await provider.gmailIdentity(external);
  const email = await provider.getEmail(external, job.email_id);
  await persistThread(
    db,
    workspace,
    external,
    mapThread([email], email, mailbox),
    true,
    new Set(),
    account,
    true,
  );
  // The original development importer seeded a generic display name.
  if (target.display_name === "Gmail")
    await db.query(
      `UPDATE public.connected_accounts SET display_name=$4 WHERE id=$1 AND workspace_id=$2
       AND external_account_id=$3 AND display_name='Gmail' AND status='active'`,
      [account, workspace, external, mailbox],
    );
}

// Release the queue transaction during bounded history I/O. A crashed worker's
// lease expires automatically. Only the current attempt may finish the job.
async function importHistory(
  db: PoolClient,
  job: Extract<Job, { event_type: "initial" }>,
  provider: Provider,
) {
  const {
    workspace_id: workspace,
    external_account_id: external,
    connected_account_id: account,
  } = job;
  await db.query(
    `UPDATE public.gmail_webhook_events SET last_attempt_at=now(), attempts=attempts+1,
     next_attempt_at=now()+interval '10 minutes' WHERE event_id=$1`,
    [job.event_id],
  );
  await db.query("COMMIT");
  let success = false;
  try {
    if ((await inspectTarget(db, workspace, external)) !== account)
      throw new InvalidEvent();
    const mailbox = await provider.gmailIdentity(external);
    const batch = await collectHistory(provider, external, mailbox, 20);
    success = batch.failed === 0;
    for (const thread of batch.threads) {
      try {
        await persistThread(
          db,
          workspace,
          external,
          thread,
          true,
          new Set(),
          account,
        );
      } catch {
        success = false;
      }
    }
  } catch {
    success = false;
  }
  await db.query(
    `UPDATE public.gmail_webhook_events SET
       status=CASE WHEN $3 THEN 'processed' WHEN attempts>=8 THEN 'failed' ELSE 'pending' END,
       processed_at=CASE WHEN $3 THEN now() END,
       error_class=CASE WHEN $3 THEN NULL ELSE 'import_failure' END,
       next_attempt_at=now()+interval '15 seconds'*power(2,least(attempts-1,7))
     WHERE event_id=$1 AND attempts=$2 AND status='pending'`,
    [job.event_id, job.attempts + 1, success],
  );
}

export async function processNext(
  pool = getDatabasePool(),
  provider: Provider = createUnipileClient(),
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const {
      rows: [event],
    } =
      await db.query<Job>(`SELECT * FROM public.gmail_webhook_events WHERE status='pending'
   AND next_attempt_at<=now() ORDER BY next_attempt_at,received_at LIMIT 1 FOR UPDATE SKIP LOCKED`);
    if (!event) {
      await db.query("COMMIT");
      return false;
    }
    if (event.event_type === "initial") {
      await importHistory(db, event, provider);
      return true;
    }
    await db.query("SAVEPOINT work");
    try {
      await processDelivery(db, event, provider);
      await db.query(
        "UPDATE public.gmail_webhook_events SET status='processed',processed_at=now(),last_attempt_at=now(),attempts=attempts+1,error_class=NULL WHERE event_id=$1",
        [event.event_id],
      );
    } catch (error) {
      await db.query("ROLLBACK TO SAVEPOINT work");
      const permanent =
        error instanceof InvalidEvent ||
        error instanceof InvalidMailbox ||
        (error instanceof Error &&
          /^(Invalid email response\.|Email identity mismatch\.|Reserved thread identifier\.)$/.test(
            error.message,
          ));
      if (event.event_type === "verify" && (permanent || event.attempts >= 7))
        await db.query(
          "UPDATE public.gmail_connections SET status='failed' WHERE id=$1 AND status='verifying'",
          [event.connection_id],
        );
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
            "UPDATE public.gmail_webhook_events SET status='pending',attempts=0,next_attempt_at=now(),error_class=NULL WHERE event_id=$1 AND status='failed' AND event_type<>'verify'",
            [id],
          )
        ).rowCount,
      );
    } else if (command === "start") {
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
