import type { Conversation, Page } from "./conversation-types.js";
import { getDatabasePool } from "./db.js";

const selectConversation = `
  SELECT c.id, c.subject, c.status, c.is_unread AS "isUnread",
         c.is_priority AS "isPriority", c.needs_reply AS "needsReply",
         t.id AS "contactId", t.display_name AS "contactDisplayName",
         a.id AS "connectedAccountId", a.channel,
         substr(m.body, 1, 160) AS "lastMessagePreview",
         coalesce(m.sent_at, m.created_at) AS "lastMessageAt",
         c.created_at AS "createdAt", c.updated_at AS "updatedAt"
  FROM public.conversations c
  JOIN public.workspaces w ON w.id = c.workspace_id
  JOIN public.connected_accounts a ON a.workspace_id = c.workspace_id AND a.id = c.connected_account_id
  JOIN public.contacts t ON t.workspace_id = c.workspace_id AND t.connected_account_id = a.id AND t.id = c.contact_id
  LEFT JOIN public.messages m ON m.workspace_id = c.workspace_id AND m.conversation_id = c.id
    AND m.id = (
      SELECT latest.id FROM public.messages latest
      WHERE latest.workspace_id = c.workspace_id AND latest.conversation_id = c.id
      ORDER BY coalesce(latest.sent_at, latest.created_at) DESC, latest.id DESC LIMIT 1
    )
  WHERE c.workspace_id = $1 AND w.owner_user_id = $2`;

type Query = (
  sql: string,
  values: (string | number)[],
) => Promise<{ rows: Conversation[] }>;

export function conversationStore(
  query: Query = (sql, values) => getDatabasePool().query(sql, values),
) {
  return {
    async list(workspaceId: string, ownerId: string, page: Page) {
      const { rows } = await query(
        `${selectConversation}
        ORDER BY coalesce(m.sent_at, m.created_at, c.created_at) DESC, c.id DESC
        LIMIT $3 OFFSET $4`,
        [workspaceId, ownerId, page.limit, page.offset],
      );
      return rows;
    },
    async find(workspaceId: string, ownerId: string, conversationId: string) {
      const { rows } = await query(`${selectConversation} AND c.id = $3`, [
        workspaceId,
        ownerId,
        conversationId,
      ]);
      return rows[0] ?? null;
    },
  };
}
