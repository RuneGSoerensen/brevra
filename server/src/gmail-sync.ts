import { parseArgs } from "node:util";
import { getDatabasePool } from "./db.js";
import {
  createUnipileClient,
  UnipileError,
} from "./integrations/unipile/client.js";
import { collectHistory } from "./gmail-history.js";
import { inspectTarget, persistThread, stats } from "./gmail-store.js";

async function sync() {
  const { values } = parseArgs({
    options: {
      "workspace-id": { type: "string" },
      limit: { type: "string" },
      "dry-run": { type: "boolean" },
      apply: { type: "boolean" },
    },
  });
  const workspace = values["workspace-id"]?.toLowerCase();
  const limit = Number(values.limit);
  if (
    !workspace ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(workspace) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 20 ||
    !!values.apply === !!values["dry-run"]
  )
    throw new UnipileError(
      "Specify --workspace-id=<uuid>, --limit=1 through 20, and exactly one of --dry-run or --apply.",
    );
  const external = process.env.UNIPILE_EXPECTED_GOOGLE_ACCOUNT_ID;
  if (!external) throw new UnipileError("Missing development account ID.");
  const source = createUnipileClient();
  const pool = getDatabasePool();
  try {
    const db = await pool.connect();
    try {
      const account = await inspectTarget(db, workspace, external);
      const mailbox = await source.gmailIdentity(external);
      const history = await collectHistory(source, external, mailbox, limit);
      const totals = stats();
      let skippedMessages = 0;
      let failedThreads = history.failed;
      const plannedContacts = new Set<string>();
      for (const thread of history.threads) {
        skippedMessages += thread.skipped;
        try {
          const delta = await persistThread(
            db,
            workspace,
            external,
            thread,
            !!values.apply,
            plannedContacts,
            account,
          );
          for (const entity of [
            "contacts",
            "conversations",
            "messages",
          ] as const)
            for (const count of ["planned", "existing", "inserted"] as const)
              totals[entity][count] += delta[entity][count];
        } catch {
          failedThreads++;
        }
      }
      console.log(
        JSON.stringify({
          mode: values.apply ? "apply" : "dry-run",
          ...totals,
          skippedMessages,
          oversizedThreads: history.oversized,
          failedThreads,
        }),
      );
      if (failedThreads) process.exitCode = 1;
    } finally {
      db.release();
    }
  } finally {
    await pool.end();
  }
}

sync().catch((error) => {
  console.error(
    error instanceof UnipileError
      ? error.message
      : "Gmail sync failed. Check the workspace, account association, database and provider response.",
  );
  process.exitCode = 1;
});
