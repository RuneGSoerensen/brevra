import type { Message, Page } from "./conversation-types.js";
import { getDatabasePool } from "./db.js";

type Query = (
  sql: string,
  values: (string | number)[],
) => Promise<{ rows: (Message & { errorCode?: string; started?: Date })[] }>;

export function messageStore(
  query: Query = (sql, values) => getDatabasePool().query(sql, values),
) {
  return {
    async list(
      workspaceId: string,
      ownerId: string,
      conversationId: string,
      page: Page,
      newest = false,
    ) {
      const { rows } = await query(
        `
        SELECT m.id, m.conversation_id AS "conversationId", m.direction,
               m.body, m.status,m.send_request_id as "sendRequestId",m.send_attempt as "attempt",
m.error_code as "errorCode",m.send_started_at as started, m.sent_at AS "sentAt", m.created_at AS "createdAt"
        FROM public.messages m
        JOIN public.workspaces w ON w.id = m.workspace_id
        WHERE m.workspace_id = $1 AND w.owner_user_id = $2 AND m.conversation_id = $3
        ORDER BY coalesce(m.sent_at, m.created_at) ${newest ? "DESC" : "ASC"}, m.id ${newest ? "DESC" : "ASC"}
        LIMIT $4 OFFSET $5`,
        [workspaceId, ownerId, conversationId, page.limit, page.offset],
      );
      return rows.map(({ errorCode, started, ...row }) => ({
        ...row,
        uncertain:
          row.status === "pending" &&
          (errorCode === "unknown" ||
            (!!started && Date.now() - Number(started) > 45000)),
      }));
    },
  };
}
