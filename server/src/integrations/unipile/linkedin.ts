import type { ImportedThread } from "../../gmail-store.js";
import type { UnipileAccount } from "./client.js";
import { identifier, object } from "./email.js";

export class InvalidLinkedInIdentity extends Error {}

type Get = (
  account: string,
  path: string,
  query?: Record<string, string>,
) => Promise<unknown>;

function segment(id: string) {
  if (!identifier(id)) throw new InvalidLinkedInIdentity();
  return encodeURIComponent(id);
}

function directChat(raw: unknown, self: string, expected?: string) {
  if (
    !object(raw) ||
    raw.object !== "Chat" ||
    raw.provider !== "linkedin" ||
    !identifier(raw.id) ||
    (expected !== undefined && raw.id !== expected)
  )
    throw new InvalidLinkedInIdentity();
  if (
    raw.type !== "1to1" ||
    raw.is_1to1 !== true ||
    raw.is_group !== false ||
    raw.is_channel !== false
  )
    return;
  const peer = raw.user;
  if (peer !== undefined && !object(peer)) throw new InvalidLinkedInIdentity();
  if (peer && peer.type !== "individual") return;
  const id = peer?.id ?? raw.user_id;
  // Neither participant field is mandatory on Chat. Never use a name as an ID.
  if (id === undefined) return;
  if (!identifier(id) || (raw.user_id !== undefined && raw.user_id !== id))
    throw new InvalidLinkedInIdentity();
  if (id === self) return;
  const name =
    typeof peer?.display_name === "string" && peer.display_name.trim()
      ? peer.display_name.trim()
      : (typeof raw.name === "string" && raw.name.trim()) || "LinkedIn";
  return {
    id: raw.id,
    contact: { id, name },
    unread: typeof raw.unread_count === "number" && raw.unread_count > 0,
  };
}
type Chat = NonNullable<ReturnType<typeof directChat>>;

function textMessage(
  raw: unknown,
  chat: Chat,
  self: string,
  expected?: string,
) {
  if (
    !object(raw) ||
    raw.object !== "Message" ||
    raw.provider !== "linkedin" ||
    !identifier(raw.id) ||
    (expected !== undefined && raw.id !== expected) ||
    raw.chat_id !== chat.id
  )
    throw new InvalidLinkedInIdentity();
  if (
    raw.is_event ||
    raw.is_deleted ||
    raw.is_hidden ||
    (object(raw.specifics) && raw.specifics.type !== "MESSAGE") ||
    typeof raw.text !== "string" ||
    !raw.text.trim()
  )
    return;
  if (
    typeof raw.is_sender !== "boolean" ||
    raw.sender_id !== (raw.is_sender ? self : chat.contact.id) ||
    typeof raw.timestamp !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(raw.timestamp) ||
    !Number.isFinite(Date.parse(raw.timestamp))
  )
    throw new InvalidLinkedInIdentity();
  return {
    id: raw.id,
    contact: chat.contact,
    subject: null,
    body: raw.text,
    date: raw.timestamp,
    outgoing: raw.is_sender,
    unread: !raw.is_sender && chat.unread,
  };
}

// A filtered page can be empty and still have a continuation. Limit provider
// work even for repeated cursors, duplicates or long runs of skipped records.
async function* pages(
  get: Get,
  account: string,
  path: string,
  size: number,
  filter: Record<string, string> = {},
) {
  let cursor: string | undefined;
  const visited = new Set<string>();
  for (let i = 0; i < 5; i++) {
    const page = await get(
      account,
      path,
      cursor ? { cursor } : { ...filter, limit: String(size) },
    );
    if (!object(page) || !Array.isArray(page.data) || page.data.length > size)
      throw Error("Invalid LinkedIn page.");
    yield* page.data as unknown[];
    if (page.next_cursor == null || page.next_cursor === "") return;
    if (typeof page.next_cursor !== "string" || visited.has(page.next_cursor))
      throw Error("Invalid LinkedIn cursor.");
    cursor = page.next_cursor;
    visited.add(cursor);
  }
}

export function linkedInSource(
  readAccount: (
    id: string,
  ) => Promise<{ raw: unknown; account: UnipileAccount }>,
  get: Get,
) {
  async function identity(id: string) {
    const { raw, account } = await readAccount(id);
    if (
      !object(raw) ||
      account.provider !== "linkedin" ||
      account.id !== id ||
      !identifier(raw.user_id) ||
      typeof raw.is_locked !== "boolean" ||
      !object(raw.metadata)
    )
      throw new InvalidLinkedInIdentity();
    const self = raw.user_id;
    const displayName =
      typeof raw.name === "string" && raw.name.trim()
        ? raw.name.trim()
        : "LinkedIn";
    const single = raw.metadata.products_connection_status === undefined;
    const classic = single ? account.status : account.products.classic;
    let status =
      raw.is_locked || account.status === "paused"
        ? "paused"
        : classic === "disconnected"
          ? "reauth_required"
          : classic === "errored"
            ? "unavailable"
            : classic === "running"
              ? "active"
              : "ineligible";
    // A single product may omit the map. Confirm which inbox is enabled.
    let multiple = Object.keys(account.products).length > 1;
    if (single && status === "active") {
      const inboxes = await get(id, "/inboxes");
      if (!object(inboxes) || !Array.isArray(inboxes.data))
        throw Error("Invalid LinkedIn inboxes.");
      const enabled = new Set<string>();
      for (const inbox of inboxes.data) {
        if (
          !object(inbox) ||
          inbox.object !== "Inbox" ||
          !identifier(inbox.id) ||
          typeof inbox.disabled !== "boolean"
        )
          throw Error("Invalid LinkedIn inbox.");
        if (!inbox.disabled) enabled.add(inbox.id);
      }
      if (!enabled.has("CLASSIC")) status = "ineligible";
      multiple = enabled.size > 1 || !!inboxes.next_cursor;
    }
    return { self, displayName, status, multiple };
  }

  async function* chats(id: string, self: string) {
    const seen = new Set<string>();
    for await (const raw of pages(get, id, "/inboxes/CLASSIC/chats", 20, {
      type: "1to1",
    })) {
      const chat = directChat(raw, self);
      if (!chat || seen.has(chat.id)) continue;
      seen.add(chat.id);
      yield chat;
      if (seen.size === 20) return;
    }
  }

  async function history(id: string) {
    const { self, status } = await identity(id);
    if (status !== "active") throw Error("LinkedIn unavailable.");
    const threads: ImportedThread[] = [];
    let failed = 0;
    for await (const chat of chats(id, self)) {
      try {
        const messages = new Map<string, ImportedThread["messages"][number]>();
        const path = "/chats/" + segment(chat.id) + "/messages";
        for await (const raw of pages(get, id, path, 50)) {
          const message = textMessage(raw, chat, self);
          if (message) messages.set(message.id, message);
          if (messages.size === 50) break;
        }
        threads.push({
          provider: "linkedin",
          id: chat.id,
          messages: [...messages.values()].sort(
            (a, b) =>
              Date.parse(a.date) - Date.parse(b.date) ||
              a.id.localeCompare(b.id),
          ),
        });
      } catch {
        failed++;
      }
    }
    return { threads, failed };
  }

  async function delivery(
    id: string,
    chatId: string,
    messageId: string,
  ): Promise<ImportedThread | undefined> {
    const { self, status, multiple } = await identity(id);
    if (status !== "active") throw Error("LinkedIn unavailable.");
    const path = "/chats/" + segment(chatId);
    let chat: Chat | undefined;
    // Message has no inbox field. If a link was reconfigured with additional
    // products, require positive Classic membership before reading its text.
    if (multiple) {
      for await (const candidate of chats(id, self)) {
        if (candidate.id === chatId) {
          chat = candidate;
          break;
        }
      }
    } else {
      chat = directChat(await get(id, path), self, chatId);
    }
    if (!chat) return;
    const raw = await get(id, path + "/messages/" + segment(messageId));
    const message = textMessage(raw, chat, self, messageId);
    if (message)
      return { provider: "linkedin", id: chat.id, messages: [message] };
  }
  async function verifyChat(id: string, chatId: string, peer: string) {
    const { self, status, multiple } = await identity(id);
    if (status !== "active" || multiple) return false;
    const raw = await get(id, "/chats/" + segment(chatId));
    return (
      object(raw) &&
      object(raw.user) &&
      raw.user.type === "individual" &&
      directChat(raw, self, chatId)?.contact.id === peer
    );
  }
  return { identity, history, delivery, verifyChat };
}
