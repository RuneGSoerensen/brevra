import { createHash } from "node:crypto";
import express from "express";
import type { Pool, PoolClient } from "pg";
import { getDatabasePool } from "./db.js";
import { uuid } from "./conversation-routes.js";
import { conversationStore } from "./conversations.js";
import { loadContext } from "./ai/context.js";
import { fingerprint } from "./ai/drafts.js";
import { createUnipileClient, Refused } from "./integrations/unipile/client.js";
import {
  identifier,
  object,
  excludedFolders,
} from "./integrations/unipile/email.js";

type Intent = { sendRequestId: string } & (
  | { text: string }
  | { draftId: string; version: number }
  | { retryAttempt: number }
);
type Scope = { workspace: string; owner: string; conversation: string };
type Target = {
  account: string;
  external: string;
  provider: "linkedin" | "google";
  mailbox: string;
  peer: string;
  thread: string;
  reference: string;
  body: string;
  hash: string;
  draft: string | null;
};
class Invalid extends Error {
  constructor(readonly status: number) {
    super();
  }
}
function validText(s: unknown): s is string {
  return (
    typeof s === "string" &&
    !!s.trim() &&
    s.length <= 4000 &&
    !/[\p{Cs}\x00]/u.test(s)
  );
}
function valid(v: unknown): v is Intent {
  if (
    !object(v) ||
    typeof v.sendRequestId !== "string" ||
    !uuid.test(v.sendRequestId)
  )
    return false;
  const n = Object.keys(v).length;
  const positive = (i: unknown) =>
    typeof i === "number" && Number.isSafeInteger(i) && i > 0;
  return n === 2
    ? validText(v.text) || positive(v.retryAttempt)
    : n === 3 &&
        typeof v.draftId === "string" &&
        uuid.test(v.draftId) &&
        positive(v.version);
}
async function transaction<T>(
  pool: Pool,
  operation: (db: PoolClient) => Promise<T>,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await operation(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

// Run once before provider reads and again under lock immediately before the claim.
async function authorize(
  db: PoolClient,
  { workspace, owner, conversation }: Scope,
  input: Intent,
  verified?: Target,
) {
  const ids = [workspace, conversation, owner];
  const {
    rows: [a],
  } = await db.query<
    Pick<
      Target,
      "account" | "external" | "provider" | "mailbox" | "thread" | "peer"
    > & { status: string; gmail_send: boolean; channel: string }
  >(
    `SELECT a.id as account,a.external_account_id as external,a.provider,a.display_name as mailbox,
a.status,a.gmail_send,a.channel,c.external_conversation_id as thread,t.external_contact_id as peer
FROM conversations c JOIN workspaces w ON w.id=c.workspace_id
JOIN connected_accounts a ON a.workspace_id=w.id AND a.id=c.connected_account_id
JOIN contacts t ON t.workspace_id=w.id AND t.connected_account_id=a.id AND t.id=c.contact_id
WHERE w.id=$1 AND c.id=$2 AND w.owner_user_id=$3 FOR UPDATE OF c FOR SHARE OF w,a,t`,
    ids,
  );
  if (!a) throw new Invalid(404);
  const {
    rows: [prior],
  } = await db.query<{
    id: string;
    conversation_id: string;
    connected_account_id: string;
    ai_draft_id: string | null;
    version: number | null;
    body: string;
    status: "pending" | "failed" | "sent";
    send_attempt: number;
    send_started_at: Date | null;
    error_code: string | null;
    recipient_address: string;
    send_context: string | null;
  }>(
    `SELECT m.*,d.version FROM messages m LEFT JOIN ai_drafts d ON d.id=m.ai_draft_id WHERE m.workspace_id=$1 AND send_request_id=$2 FOR UPDATE OF m`,
    [workspace, input.sendRequestId],
  );
  if (prior) {
    if (
      prior.conversation_id !== conversation ||
      prior.connected_account_id !== a.account ||
      ("text" in input && (prior.ai_draft_id || input.text !== prior.body)) ||
      ("draftId" in input &&
        (prior.ai_draft_id !== input.draftId.toLowerCase() ||
          prior.version !== input.version))
    )
      throw new Invalid(409);
    if (
      !("retryAttempt" in input) ||
      prior.status !== "failed" ||
      prior.send_attempt !== input.retryAttempt
    )
      return {
        outcome: {
          status: prior.status,
          uncertain:
            prior.error_code === "unknown" ||
            (prior.status === "pending" &&
              Date.now() - Number(prior.send_started_at) > 45000),
        },
      };
    if (prior.error_code !== "refused" || prior.recipient_address !== a.peer)
      throw new Invalid(409);
  } else if ("retryAttempt" in input) throw new Invalid(404);
  if (
    a.status !== "active" ||
    !(
      (a.provider === "google" && a.channel === "email" && a.gmail_send) ||
      (a.provider === "linkedin" && a.channel === "linkedin")
    )
  )
    throw new Invalid(403);
  if (!identifier(a.peer) || !identifier(a.thread)) throw new Invalid(422);
  const query = db.query.bind(db);
  const row = await conversationStore(query).find(
    workspace,
    owner,
    conversation,
  );
  if (!row) throw new Invalid(404);
  const context = await loadContext(workspace, owner, row, query);
  if (!context) throw new Invalid("draftId" in input || prior ? 409 : 422);
  const contextHash = fingerprint(context);
  // Bind an explicit retry to the original destination as well as the AI context.
  const hash = createHash("sha256")
    .update(
      JSON.stringify([
        contextHash,
        a.external,
        a.provider,
        a.thread,
        a.peer,
        a.mailbox,
      ]),
    )
    .digest("hex");
  if (prior && prior.send_context !== hash) throw new Invalid(409);
  const {
    rows: [source],
  } = await db.query("SELECT external_message_id FROM messages WHERE id=$1", [
    context.basedOnMessageId,
  ]);
  const reference = source.external_message_id;
  let body = "text" in input ? input.text : prior?.body;
  const draft =
    "draftId" in input ? input.draftId : (prior?.ai_draft_id ?? null);
  if (draft) {
    const {
      rows: [d],
    } = await db.query(
      "SELECT status,approved_at,context_hash,is_current,text,version FROM ai_drafts WHERE workspace_id=$1 AND conversation_id=$2 AND id=$3 FOR UPDATE",
      [workspace, conversation, draft],
    );
    if (!d) throw new Invalid(404);
    if (
      d.status !== "approved" ||
      !d.approved_at ||
      d.context_hash !== contextHash ||
      (prior
        ? d.is_current || d.text !== body
        : !d.is_current || !("draftId" in input) || d.version !== input.version)
    )
      throw new Invalid(409);
    body = d.text;
  }
  if (!validText(body) || !identifier(reference)) throw new Invalid(422);
  const target: Target = { ...a, body, reference, hash, draft };
  if (!verified) return { target };
  if (
    target.hash !== verified.hash ||
    target.reference !== verified.reference ||
    target.account !== verified.account ||
    target.body !== verified.body ||
    target.draft !== verified.draft
  )
    throw new Invalid(409);
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,67))", [
    owner,
  ]);
  const recent = await db.query(
    `SELECT 1 FROM messages m JOIN workspaces w ON w.id=m.workspace_id
WHERE w.owner_user_id=$1 AND m.send_started_at>now()-interval '1 minute' LIMIT 10`,
    [owner],
  );
  if (recent.rows.length >= 10) throw new Invalid(429);
  if (prior)
    await db.query(
      `UPDATE messages SET status='pending',send_started_at=clock_timestamp(),error_code=null,send_attempt=send_attempt+1 WHERE id=$1`,
      [prior.id],
    );
  else {
    const inserted = await db.query(
      `INSERT INTO messages(workspace_id,conversation_id,connected_account_id,send_request_id,ai_draft_id,body,recipient_address,direction,status,approved_at,send_started_at,send_context,send_attempt)
VALUES($1,$2,$3,$4,$5,$6,$7,'outgoing','pending',clock_timestamp(),clock_timestamp(),$8,1) ON CONFLICT DO NOTHING`,
      [
        workspace,
        conversation,
        a.account,
        input.sendRequestId,
        draft,
        body,
        a.peer,
        hash,
      ],
    );
    if (!inserted.rowCount) throw new Invalid(409);
  }
  return { target };
}

function mailboxKey(value: string) {
  const [local, domain] = value.toLowerCase().split("@");
  const name = local.split("+")[0];
  return domain === "gmail.com" || domain === "googlemail.com"
    ? name.replaceAll(".", "") + "@gmail.com"
    : name + "@" + domain;
}

async function prepare(
  client: ReturnType<typeof createUnipileClient>,
  target: Target,
) {
  const { external, provider, thread, peer, reference, body, mailbox } = target;
  if (provider === "linkedin") {
    if (!(await client.linkedin.verifyChat(external, thread, peer)))
      throw new Invalid(422);
    return () => client.sendLinkedIn(external, thread, body);
  }
  const account = await client.gmailAccount(external);
  if (
    !account.canSend ||
    account.status !== "active" ||
    account.mailbox !== mailbox
  )
    throw new Invalid(403);
  if (
    !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(peer) ||
    mailboxKey(peer) === mailboxKey(mailbox) ||
    thread.startsWith("single:")
  )
    throw new Invalid(422);
  const emails = await client.getThread(external, thread);
  const original = emails.find((e) => e.id === reference);
  if (
    !original ||
    original.folders.includes("SENT") ||
    /[\r\n]/.test(original.subject)
  )
    throw new Invalid(422);
  for (const e of emails) {
    const outgoing = e.folders.includes("SENT");
    if (
      e.thread !== thread ||
      !e.safeHeaders ||
      e.folders.some((f) => excludedFolders.includes(f)) ||
      e.from.length !== 1 ||
      e.to.length !== 1 ||
      e.cc.length ||
      e.bcc.length ||
      e.from[0].email !== (outgoing ? mailbox : peer) ||
      e.to[0].email !== (outgoing ? peer : mailbox) ||
      !e.replyTo ||
      e.replyTo.length > 1 ||
      e.replyTo.some((p) => p.email !== e.from[0].email) ||
      (!outgoing && Date.parse(e.date) > Date.parse(original.date))
    )
      throw new Invalid(422);
  }
  return () =>
    client.sendEmail(external, peer, reference, original.subject, body);
}

async function finish(
  pool: Pool,
  scope: Scope,
  input: Intent,
  target: Target,
  externalId: string,
) {
  await transaction(pool, async (db) => {
    // Share the import lock. A webhook may already have stored this exact provider ID.
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      target.external,
    ]);
    const {
      rows: [copy],
    } = await db.query(
      `SELECT id,conversation_id,send_request_id,direction,sent_at FROM messages WHERE workspace_id=$1 AND connected_account_id=$2 AND external_message_id=$3 FOR UPDATE`,
      [scope.workspace, target.account, externalId],
    );
    if (copy) {
      if (
        copy.conversation_id !== scope.conversation ||
        copy.send_request_id ||
        copy.direction !== "outgoing"
      )
        throw Error();
      await db.query("DELETE FROM messages WHERE id=$1", [copy.id]);
    }
    const updated = await db.query(
      `UPDATE messages SET status='sent',external_message_id=$4,sent_at=$5,error_code=null
WHERE workspace_id=$1 AND conversation_id=$2 AND send_request_id=$3 AND status='pending'`,
      [
        scope.workspace,
        scope.conversation,
        input.sendRequestId,
        externalId,
        copy?.sent_at ?? null,
      ],
    );
    if (!updated.rowCount) throw Error();
  });
}

export function sending(
  pool = getDatabasePool,
  provider = () => createUnipileClient(),
  enabled = () => process.env.BREVRA_SEND_ENABLED === "true",
) {
  const parse = express.json({ limit: "24kb", inflate: false });
  const attempts = new Map<string, number[]>();
  const handler: express.RequestHandler = async (req, res) => {
    const input: unknown = req.body;
    if (!valid(input) || Object.keys(req.query).length) {
      console.warn("Reply blocked: invalid request");
      res.sendStatus(400);
      return;
    }
    if (!enabled()) {
      console.warn("Reply blocked: sending disabled");
      res.sendStatus(403);
      return;
    }
    const scope = {
      owner: req.authUser!.id,
      workspace: String(req.params.workspaceId),
      conversation: String(req.params.conversationId).toLowerCase(),
    };
    let stage = "authorization";
    try {
      const first = await transaction(pool(), (db) =>
        authorize(db, scope, input),
      );
      if (first.outcome) {
        console.info("Reply already recorded", first.outcome.status);
        res.json(first.outcome);
        return;
      }
      const cutoff = Date.now() - 60000;
      for (const [id, times] of attempts)
        if (times.at(-1)! <= cutoff) attempts.delete(id);
      const recent = (attempts.get(scope.owner) ?? []).filter(
        (t) => t > cutoff,
      );
      if (recent.length >= 20) throw new Invalid(429);
      attempts.set(scope.owner, [...recent, Date.now()]);
      stage = "provider verification";
      const send = await prepare(provider(), first.target).catch(
        async (error) => {
          if (
            error instanceof Invalid &&
            error.status === 403 &&
            first.target.provider === "google"
          ) {
            await pool().query(
              "UPDATE connected_accounts SET gmail_send=false WHERE workspace_id=$1 AND id=$2 AND external_account_id=$3 AND provider='google'",
              [scope.workspace, first.target.account, first.target.external],
            );
          }
          throw error;
        },
      );
      if (!enabled() || res.destroyed) throw new Invalid(403);
      stage = "claim";
      const claim = await transaction(pool(), (db) =>
        authorize(db, scope, input, first.target),
      );
      if (claim.outcome) {
        console.info("Reply already recorded", claim.outcome.status);
        res.json(claim.outcome);
        return;
      }
      let externalId: string | undefined;
      stage = "dispatch";
      console.info("Dispatching reply", first.target.provider);
      try {
        externalId = await send();
        stage = "recording provider acceptance";
        await finish(pool(), scope, input, claim.target, externalId);
        console.info("Reply accepted by provider", first.target.provider);
        res.json({ status: "sent" });
      } catch (error) {
        const refused = !externalId && error instanceof Refused;
        if (refused) console.warn("Reply refused by provider", error.reason);
        else console.error("Reply outcome uncertain", { stage });
        const status = refused ? "failed" : "pending";
        const updated = await pool()
          .query(
            "UPDATE messages SET status=$3,error_code=$4 WHERE workspace_id=$1 AND send_request_id=$2 AND status='pending'",
            [
              scope.workspace,
              input.sendRequestId,
              status,
              refused ? "refused" : "unknown",
            ],
          )
          .catch(() => null);
        res.json(
          updated?.rowCount
            ? { status, uncertain: !refused }
            : { status: "pending", uncertain: true },
        );
      }
    } catch (e) {
      const status = e instanceof Invalid ? e.status : 502;
      console.warn("Reply operation failed", { stage, status });
      res.sendStatus(status);
    }
  };
  return [
    (req, res, next) =>
      parse(req, res, (error) =>
        error ? res.sendStatus(error.status === 413 ? 413 : 400) : next(),
      ),
    handler,
  ] as express.RequestHandler[];
}
