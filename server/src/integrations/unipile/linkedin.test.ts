import test from "node:test";
import assert from "node:assert/strict";
import { createUnipileClient } from "./client.js";
import { InvalidLinkedInIdentity } from "./linkedin.js";

const env = {
  UNIPILE_API_KEY: "fixture",
  UNIPILE_BASE_URL: "https://api.unipile.com/v2",
};
const account = {
  object: "Account",
  id: "acc_person",
  provider: "linkedin",
  is_locked: false,
  name: "Test Owner",
  user_id: "self",
  status: "running",
  metadata: { products_connection_status: { classic: "running" } },
};
const chat = {
  object: "Chat",
  provider: "linkedin",
  id: "chat=/",
  type: "1to1",
  is_1to1: true,
  is_group: false,
  is_channel: false,
  unread_count: 1,
  user_id: "peer",
  user: { id: "peer", type: "individual", display_name: "Test Peer" },
};
const incoming = {
  object: "Message",
  provider: "linkedin",
  chat_id: chat.id,
  id: "msg/=",
  is_sender: false,
  sender_id: "peer",
  text: "Hello",
  timestamp: "2026-12-10T12:30:01.123Z",
  specifics: { type: "MESSAGE" },
};
const source = (read: (url: URL) => unknown) =>
  createUnipileClient(env, async (input, init) => {
    assert.equal(init?.method, "GET");
    return Response.json(read(new URL(String(input))));
  }).linkedin;

test("LinkedIn uses independent Classic availability, lock and verified identity", async () => {
  const identity = (patch: object) =>
    source((url) =>
      url.pathname.endsWith("/inboxes")
        ? { data: [{ object: "Inbox", id: "CLASSIC", disabled: false }] }
        : { ...account, ...patch },
    ).identity(account.id);
  for (const patch of [
    { id: "acc_other" },
    { provider: "google" },
    { user_id: "" },
  ])
    await assert.rejects(identity(patch), InvalidLinkedInIdentity);
  assert.equal((await identity({ metadata: {} })).status, "active");
  assert.equal((await identity({ is_locked: true })).status, "paused");
  for (const [classic, expected] of [
    ["running", "active"],
    ["disconnected", "reauth_required"],
    ["errored", "unavailable"],
  ]) {
    const result = await identity({
      status: "partial",
      metadata: {
        products_connection_status: { classic, recruiter: "disconnected" },
      },
    });
    assert.equal(result.status, expected);
  }
  assert.equal(
    (
      await identity({
        metadata: { products_connection_status: { company: "running" } },
      })
    ).status,
    "ineligible",
  );
});

test("Classic history follows opaque cursors through empty and overlapping pages, normalizing only direct texts", async () => {
  const cursor = "token=/+";
  const urls: URL[] = [];
  const client = source((url) => {
    urls.push(url);
    if (url.pathname === "/v2/accounts/acc_person") return account;
    const next = url.searchParams.has("cursor");
    if (next) assert.deepEqual([...url.searchParams], [["cursor", cursor]]);
    if (url.pathname === "/v2/acc_person/inboxes/CLASSIC/chats") {
      if (!next) return { data: [], next_cursor: cursor };
      return {
        data: [
          { ...chat, is_group: true },
          { ...chat, type: "channel" },
          chat,
          chat,
        ],
      };
    }
    assert.equal(url.pathname, "/v2/acc_person/chats/chat%3D%2F/messages");
    if (!next) return { data: [incoming], next_cursor: cursor };
    return {
      data: [
        incoming,
        {
          ...incoming,
          id: "out",
          sender_id: "self",
          is_sender: true,
          timestamp: "2026-12-09T01:00:00Z",
        },
        { ...incoming, id: "deleted", is_deleted: true },
        { ...incoming, id: "event", is_event: true },
        { ...incoming, id: "inmail", specifics: { type: "INMAIL" } },
        { ...incoming, id: "file", text: undefined },
      ],
    };
  });
  const result = await client.history(account.id);
  assert.equal(urls.length, 5);
  assert.equal(result.failed, 0);
  assert.equal(result.threads.length, 1);
  assert.deepEqual(
    result.threads[0].messages.map((m) => [
      m.id,
      m.outgoing,
      m.unread,
      m.contact.name,
    ]),
    [
      ["out", true, false, "Test Peer"],
      [incoming.id, false, true, "Test Peer"],
    ],
  );
});

test("history caps recent chats and texts even when more pages exist", async () => {
  let requests = 0;
  const client = source((url) => {
    requests++;
    if (url.pathname === "/v2/accounts/acc_person") return account;
    if (url.pathname.endsWith("/CLASSIC/chats"))
      return {
        data: Array.from({ length: 20 }, (_, i) => ({
          ...chat,
          id: "chat" + i,
        })),
        next_cursor: "more",
      };
    const chatId = url.pathname.split("/").at(-2);
    return {
      data: Array.from({ length: 50 }, (_, i) => ({
        ...incoming,
        chat_id: chatId,
        id: chatId + "-" + i,
      })),
      next_cursor: "more",
    };
  });
  const batch = await client.history(account.id);
  assert.equal(batch.threads.length, 20);
  assert.ok(batch.threads.every((thread) => thread.messages.length === 50));
  assert.equal(requests, 22);
});

test("webhook hydration verifies identities, rejects mismatches and skips unrelated chats", async () => {
  const hydrate = (patch: object, chatPatch = {}) =>
    source((url) => {
      if (url.pathname.startsWith("/v2/accounts/")) return account;
      if (url.pathname.endsWith("/chat%3D%2F"))
        return { ...chat, ...chatPatch };
      assert.equal(
        url.pathname,
        "/v2/acc_person/chats/chat%3D%2F/messages/msg%2F%3D",
      );
      return { ...incoming, ...patch };
    }).delivery(account.id, chat.id, incoming.id);
  assert.equal((await hydrate({}))?.messages[0].date, incoming.timestamp);
  for (const patch of [
    { chat_id: "other" },
    { id: "other" },
    { is_sender: true },
    { sender_id: "other" },
    { timestamp: "invalid" },
  ])
    await assert.rejects(hydrate(patch), InvalidLinkedInIdentity);
  assert.equal(await hydrate({}, { is_1to1: false }), undefined);
  await assert.rejects(hydrate({}, { id: "wrong" }), InvalidLinkedInIdentity);
  const multi = source((url) =>
    url.pathname.startsWith("/v2/accounts/")
      ? {
          ...account,
          metadata: {
            products_connection_status: {
              classic: "running",
              company: "running",
            },
          },
        }
      : { data: [] },
  );
  assert.equal(
    await multi.delivery(account.id, chat.id, incoming.id),
    undefined,
  );
});
