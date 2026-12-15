import type { Conversation, Message } from "../conversation-types.js";
import { getDatabasePool } from "../db.js";

type Source = Pick<Message, "id" | "direction" | "body" | "sentAt">;
type Query = (sql: string, values: string[]) => Promise<{ rows: Source[] }>;

export async function loadContext(
  workspace: string,
  owner: string,
  conversation: Conversation,
  query: Query = (sql, values) => getDatabasePool().query(sql, values),
) {
  // Reserve one slot for the latest incoming message even after many sent replies.
  const { rows } = await query(
    `WITH eligible AS (
       SELECT m.id, m.direction, m.body, m.sent_at, coalesce(m.sent_at,m.created_at) as activity,
              row_number() OVER (PARTITION BY m.direction ORDER BY coalesce(m.sent_at,m.created_at) DESC, m.id DESC) AS position
       FROM public.messages m
       JOIN public.workspaces w ON w.id = m.workspace_id
       JOIN public.conversations c ON c.workspace_id = m.workspace_id
         AND c.id = m.conversation_id AND c.connected_account_id = m.connected_account_id
       JOIN public.connected_accounts a ON a.workspace_id = c.workspace_id AND a.id = c.connected_account_id
       WHERE w.id = $1 AND w.owner_user_id = $2 AND c.id = $3 AND a.id = $4
         AND ((a.channel = 'email' AND a.provider = 'google')
           OR (a.channel = 'linkedin' AND a.provider = 'linkedin'))
         AND ((m.direction = 'incoming' AND m.status = 'received')
           OR (m.direction = 'outgoing' AND m.status = 'sent'))
         AND (m.sent_at IS NOT NULL OR m.status='sent') AND m.body ~ '[^[:space:]]'
     ), recent AS (
       SELECT * FROM eligible
       ORDER BY (direction = 'incoming' AND position = 1) DESC, activity DESC, id DESC
       LIMIT 20
     )
     SELECT id, direction, left(regexp_replace(body, '^[[:space:]]+', ''), 2400) AS body, sent_at AS "sentAt"
     FROM recent ORDER BY activity DESC, id DESC`,
    [workspace, owner, conversation.id, conversation.connectedAccountId],
  );
  return buildContext(conversation, rows);
}

function clean(value: string, limit: number) {
  const text = value
    .trim()
    .replace(/[^\s<>]+/gu, (word) => (word.includes("@") ? "[email]" : word));
  return text.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "");
}

export function buildContext(
  conversation: Pick<
    Conversation,
    "channel" | "subject" | "contactDisplayName"
  >,
  newestFirst: Source[],
) {
  const basis = newestFirst.find(
    (m) => m.direction === "incoming" && m.body.trim(),
  );
  if (!basis) return null;
  const name = conversation.contactDisplayName?.trim();
  const header = {
    channel: conversation.channel,
    subject:
      conversation.channel === "email" && conversation.subject
        ? clean(conversation.subject, 250)
        : undefined,
    contact: name && !name.includes("@") ? clean(name, 100) : undefined,
  };
  const messages = newestFirst.map((m) => ({
    direction: m.direction,
    sentAt: m.sentAt,
    text: clean(m.body, 2400),
  }));
  const incoming = messages[newestFirst.indexOf(basis)];
  const selected = new Set<typeof incoming>();
  const serialize = () =>
    JSON.stringify({
      ...header,
      messages: messages.filter((m) => selected.has(m)).reverse(),
    });

  // Measure JSON including escaping, timestamps and metadata. Truncate only the
  // final included message, without splitting a Unicode code point.
  for (const message of [incoming, ...messages.filter((m) => m !== incoming)]) {
    if (selected.size >= 20) break;
    if (!message.text) continue;
    selected.add(message);
    if (serialize().length <= 12_000) continue;
    const chars = Array.from(message.text);
    let low = 0;
    let high = chars.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      message.text = chars.slice(0, mid).join("");
      if (serialize().length <= 12_000) low = mid;
      else high = mid - 1;
    }
    message.text = chars.slice(0, low).join("");
    if (!low) selected.delete(message);
    break;
  }
  return {
    history: newestFirst.map(({ id, sentAt, direction }) => [
      id,
      sentAt,
      direction,
    ]),
    basedOnMessageId: basis.id,
    input: serialize(),
    channel: header.channel,
  };
}

export type ReplyContext = NonNullable<ReturnType<typeof buildContext>>;
