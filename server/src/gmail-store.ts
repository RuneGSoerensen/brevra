import type { PoolClient } from "pg";
import {
  channelFor,
  type AccountProvider,
} from "./integrations/unipile/client.js";

export type ImportedThread = {
  provider: AccountProvider;
  id: string;
  messages: {
    id: string;
    contact: { id: string; name?: string; email?: string };
    subject: string | null;
    body: string;
    date: string;
    unread: boolean;
    outgoing: boolean;
  }[];
};

export type Session = Pick<PoolClient, "query">;

export async function inspectTarget(
  db: Session,
  workspace: string,
  external: string,
  lock = false,
  provider: AccountProvider = "google",
) {
  const owner = await db.query(
    "SELECT id FROM public.workspaces WHERE id=$1 AND owner_user_id IS NOT NULL",
    [workspace],
  );
  if (!owner.rowCount) throw Error("Workspace unavailable.");
  const account = await db.query(
    "SELECT id,workspace_id,channel FROM public.connected_accounts WHERE provider=$2 AND status='active' AND external_account_id=$1" +
      (lock ? " FOR SHARE" : ""),
    [external, provider],
  );
  const row = account.rows[0];
  if (
    !row ||
    row.workspace_id !== workspace ||
    row.channel !== channelFor[provider]
  )
    throw Error("Account association conflict.");
  return row.id as string;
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
  thread: ImportedThread,
  apply: boolean,
  plannedContacts: Set<string>,
  expectedAccount?: string,
  inTransaction = false,
) {
  const counts = stats();
  if (!thread.messages.length) return counts;
  if (!inTransaction)
    await db.query(
      apply ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
  try {
    if (apply)
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        external,
      ]);
    const account = await inspectTarget(
      db,
      workspace,
      external,
      apply,
      thread.provider,
    );
    if (expectedAccount && account !== expectedAccount)
      throw Error("Account association conflict.");
    const scope = [workspace, account];
    const conversation = await db.query(
      `SELECT c.id, t.external_contact_id FROM public.conversations c
      JOIN public.contacts t ON t.workspace_id=c.workspace_id
        AND t.connected_account_id=c.connected_account_id AND t.id=c.contact_id
      WHERE c.workspace_id=$1 AND c.connected_account_id=$2 AND c.external_conversation_id=$3`,
      [...scope, thread.id],
    );
    let conversationId = conversation.rows[0]?.id;
    const first = thread.messages[0];
    const peer = first.contact;
    let newContact = false;
    if (conversationId) {
      if (
        thread.provider === "linkedin" &&
        conversation.rows[0].external_contact_id !== peer.id
      )
        throw Error("Chat participant mismatch.");
      counts.conversations.existing++;
    } else {
      const contact = await db.query(
        `SELECT id FROM public.contacts WHERE workspace_id=$1
        AND connected_account_id=$2 AND external_contact_id=$3`,
        [...scope, peer.id],
      );
      let contactId = contact.rows[0]?.id;
      if (contactId) counts.contacts.existing++;
      else if (apply) {
        const created = await db.query(
          `INSERT INTO public.contacts
          (workspace_id,connected_account_id,external_contact_id,email_address,display_name)
          VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [
            ...scope,
            peer.id,
            peer.email ?? null,
            peer.name || peer.email || null,
          ],
        );
        contactId = created.rows[0].id;
        counts.contacts.inserted++;
      } else if (!plannedContacts.has(peer.id)) {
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
        `SELECT conversation_id,send_request_id,sent_at FROM public.messages WHERE workspace_id=$1
        AND connected_account_id=$2 AND external_message_id=$3`,
        [...scope, msg.id],
      );
      if (prior.rowCount) {
        if (prior.rows[0].conversation_id !== conversationId)
          throw Error("Message identity conflict.");
        if (apply && prior.rows[0].send_request_id) {
          if (!msg.outgoing) throw Error("Message direction conflict.");
          if (!prior.rows[0].sent_at)
            await db.query(
              "UPDATE public.messages SET sent_at=$4 WHERE workspace_id=$1 AND connected_account_id=$2 AND external_message_id=$3 AND status='sent'",
              [...scope, msg.id, msg.date],
            );
        }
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
    if (!inTransaction) await db.query("COMMIT");
    if (newContact) plannedContacts.add(peer.id);
    return counts;
  } catch (error) {
    if (!inTransaction) await db.query("ROLLBACK");
    throw error;
  }
}
