import type { PoolClient } from "pg";
import type { GmailThread } from "./gmail-history.js";

export type Session = Pick<PoolClient, "query">;

export async function inspectTarget(
  db: Session,
  workspace: string,
  external: string,
) {
  const owner = await db.query(
    "SELECT id FROM public.workspaces WHERE id=$1 AND owner_user_id IS NOT NULL",
    [workspace],
  );
  if (!owner.rowCount) throw Error("Workspace unavailable.");
  const account = await db.query(
    "SELECT id,workspace_id,channel FROM public.connected_accounts WHERE provider='google' AND external_account_id=$1",
    [external],
  );
  const row = account.rows[0];
  if (row && (row.workspace_id !== workspace || row.channel !== "email"))
    throw Error("Account association conflict.");
  return row?.id as string | undefined;
}

function counters() {
  return { inserted: 0, existing: 0, planned: 0 };
}
export function stats() {
  return {
    contacts: counters(),
    conversations: counters(),
    messages: counters(),
  };
}

export async function persistThread(
  db: Session,
  workspace: string,
  external: string,
  thread: GmailThread,
  apply: boolean,
  plannedContacts: Set<string>,
  webHookAccount?: string,
) {
  const counts = stats();
  if (!thread.messages.length) return counts;
  if (!webHookAccount)
    await db.query(
      apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
  try {
    if (apply)
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        external,
      ]);
    let account = await inspectTarget(db, workspace, external);
    if (webHookAccount && account !== webHookAccount)
      throw Error("Account association conflict.");
    if (apply && !webHookAccount) {
      const result = await db.query(
        `INSERT INTO public.connected_accounts
        (workspace_id,channel,provider,external_account_id,display_name,status)
        VALUES ($1,'email','google',$2,'Gmail','active')
        ON CONFLICT (provider,external_account_id) DO UPDATE SET status='active'
        WHERE connected_accounts.workspace_id=excluded.workspace_id AND connected_accounts.channel='email'
        RETURNING id`,
        [workspace, external],
      );
      if (!result.rowCount) throw Error("Account association conflict.");
      account = result.rows[0].id;
    }
    const scope = [workspace, account ?? null];
    const conversation = await db.query(
      `SELECT id FROM public.conversations WHERE workspace_id=$1
      AND connected_account_id=$2 AND external_conversation_id=$3`,
      [...scope, thread.id],
    );
    let conversationId = conversation.rows[0]?.id;
    const first = thread.messages[0];
    const peer = first.contact;
    let newContact = false;
    if (conversationId) counts.conversations.existing++;
    else {
      const contact = await db.query(
        `SELECT id FROM public.contacts WHERE workspace_id=$1
        AND connected_account_id=$2 AND external_contact_id=$3`,
        [...scope, peer.email],
      );
      let contactId = contact.rows[0]?.id;
      if (contactId) counts.contacts.existing++;
      else if (apply) {
        const created = await db.query(
          `INSERT INTO public.contacts
          (workspace_id,connected_account_id,external_contact_id,email_address,display_name)
          VALUES ($1,$2,$3,$3,$4) RETURNING id`,
          [...scope, peer.email, peer.name || peer.email],
        );
        contactId = created.rows[0].id;
        counts.contacts.inserted++;
      } else if (!plannedContacts.has(peer.email)) {
        counts.contacts.planned++;
        newContact = true;
      }
      if (apply) {
        const created = await db.query(
          `INSERT INTO public.conversations
          (workspace_id,connected_account_id,external_conversation_id,contact_id,subject,is_unread,needs_reply)
          VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            ...scope,
            thread.id,
            contactId,
            first.subject,
            thread.messages.some((m) => m.unread),
            !thread.messages[thread.messages.length - 1].outgoing,
          ],
        );
        conversationId = created.rows[0].id;
        counts.conversations.inserted++;
      } else counts.conversations.planned++;
    }
    for (const msg of thread.messages) {
      const prior = await db.query(
        `SELECT conversation_id FROM public.messages WHERE workspace_id=$1
        AND connected_account_id=$2 AND external_message_id=$3`,
        [...scope, msg.id],
      );
      if (prior.rowCount) {
        if (prior.rows[0].conversation_id !== conversationId)
          throw Error("Message identity conflict.");
        counts.messages.existing++;
      } else if (apply) {
        await db.query(
          `INSERT INTO public.messages
          (workspace_id,connected_account_id,external_message_id,conversation_id,body,sent_at,direction,status)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            ...scope,
            msg.id,
            conversationId,
            msg.body,
            msg.date,
            msg.outgoing ? "outgoing" : "incoming",
            msg.outgoing ? "sent" : "received",
          ],
        );
        counts.messages.inserted++;
      } else counts.messages.planned++;
    }
    if (!webHookAccount) await db.query("COMMIT");
    if (newContact) plannedContacts.add(peer.email);
    return counts;
  } catch (error) {
    if (!webHookAccount) await db.query("ROLLBACK");
    throw error;
  }
}
