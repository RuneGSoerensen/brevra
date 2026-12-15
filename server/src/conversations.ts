import type { Conversation, Page } from "./conversation-types.js";
import { getDatabasePool } from "./db.js";

const selectConversation = `
  SELECT c.id, c.subject, c.status, c.is_unread AS "isUnread",
         c.is_priority AS "isPriority", c.needs_reply AS "needsReply",
         t.id AS "contactId", t.display_name AS "contactDisplayName",
         a.id AS "connectedAccountId", a.channel,
         a.status='active' AND (a.provider='linkedin' OR a.gmail_send) AS eligible, a.status='active' AND a.provider='google' AND NOT a.gmail_send AS upgrade,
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
      WHERE latest.workspace_id = c.workspace_id AND latest.conversation_id = c.id AND latest.status IN ('sent','received')
      ORDER BY coalesce(latest.sent_at, latest.created_at) DESC, latest.id DESC LIMIT 1
    )
  WHERE c.workspace_id = $1 AND w.owner_user_id = $2`;

export type ConversationUpdate = Partial<
  Pick<Conversation, "isUnread" | "isPriority" | "needsReply" | "status">
>;

const columns = {
  isUnread: "is_unread",
  isPriority: "is_priority",
  needsReply: "needs_reply",
  status: "status",
} as const;

export function validUpdate(value: unknown): value is ConversationUpdate {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length > 0 &&
    entries.every(
      ([key, field]) =>
        Object.hasOwn(columns, key) &&
        (key === "status"
          ? field === "open" || field === "resolved"
          : typeof field === "boolean"),
    )
  );
}

type Query = (
  sql: string,
  values: (string | number | boolean)[],
) => Promise<{ rows: Conversation[] }>;

function capability(
  row: Conversation & { eligible?: boolean; upgrade?: boolean },
) {
  const { eligible, upgrade, ...rest } = row;
  if (eligible === undefined) return rest;
  const enabled = process.env.BREVRA_SEND_ENABLED === "true";
  return {
    ...rest,
    canSend: enabled && eligible,
    needsSendPermission: enabled && upgrade,
  };
}
export function conversationStore(
  query: Query = (sql, values) => getDatabasePool().query(sql, values),
) {
  return {
    async update(
      workspaceId: string,
      ownerId: string,
      id: string,
      patch: ConversationUpdate,
    ) {
      const values: (string | boolean)[] = [workspaceId, ownerId, id];
      const assignments: string[] = [];
      for (const key of Object.keys(columns) as (keyof ConversationUpdate)[]) {
        const value = patch[key];
        if (value !== undefined)
          assignments.push(columns[key] + " = $" + values.push(value));
      }
      const { rows } = await query(
        `
        UPDATE public.conversations SET ${assignments.join(", ")}
        WHERE workspace_id = $1 AND id = $3 AND EXISTS (
          SELECT 1 FROM public.workspaces WHERE id = $1 AND owner_user_id = $2
        )
        RETURNING id, is_unread AS "isUnread", is_priority AS "isPriority",
                  needs_reply AS "needsReply", status, updated_at AS "updatedAt"`,
        values,
      );
      return rows[0] ?? null;
    },
    async list(
      workspaceId: string,
      ownerId: string,
      page: Page,
      channel?: Conversation["channel"],
    ) {
      const { rows } = await query(
        `${selectConversation}
        ${channel ? "AND a.channel = $5" : ""}
        ORDER BY coalesce(m.sent_at, m.created_at, c.created_at) DESC, c.id DESC
        LIMIT $3 OFFSET $4`,
        [
          workspaceId,
          ownerId,
          page.limit,
          page.offset,
          ...(channel ? [channel] : []),
        ],
      );
      return rows.map(capability);
    },
    async find(workspaceId: string, ownerId: string, conversationId: string) {
      const { rows } = await query(`${selectConversation} AND c.id = $3`, [
        workspaceId,
        ownerId,
        conversationId,
      ]);
      return rows[0] ? capability(rows[0]) : null;
    },
  };
}
