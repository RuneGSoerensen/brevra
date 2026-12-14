import type { createUnipileClient } from "./integrations/unipile/client.js";
import { excludedFolders, type Email } from "./integrations/unipile/email.js";

type Source = Pick<
  ReturnType<typeof createUnipileClient>,
  "listEmails" | "getThread"
>;
export function mapThread(emails: Email[], seed: Email, mailbox: string) {
  const unique = new Map<string, Email>();
  for (const email of emails) {
    if (email.thread !== seed.thread) throw Error("Thread identity mismatch.");
    unique.set(email.id, email);
  }
  if (!unique.has(seed.id)) throw Error("Incomplete provider thread.");
  const sorted = [...unique.values()].sort(
    (a, b) =>
      Date.parse(a.date) - Date.parse(b.date) || a.id.localeCompare(b.id),
  );
  const messages = sorted
    .filter((e) => !e.folders.some((f) => excludedFolders.includes(f)))
    .flatMap((e) => {
      const outgoing = e.folders.includes("SENT");
      if (!outgoing && (e.from.length !== 1 || e.from[0].email === mailbox))
        return [];
      const peers = outgoing ? [...e.to, ...e.cc, ...e.bcc] : e.from;
      const contact = peers.find(
        (p) =>
          p.email !== mailbox && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email),
      );
      if (!contact) return [];
      return [{ ...e, contact: { ...contact, id: contact.email }, outgoing }];
    });
  // Gmail native thread IDs never contain a colon. Reserve this namespace for singletons.
  if (seed.thread?.startsWith("single:"))
    throw Error("Reserved thread identifier.");
  return {
    provider: "google" as const,
    id: seed.thread ?? "single:" + seed.id,
    messages,
    skipped: unique.size - messages.length,
  };
}
export type GmailThread = ReturnType<typeof mapThread>;

export async function collectHistory(
  source: Source,
  account: string,
  mailbox: string,
  limit: number,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20)
    throw Error("Invalid thread limit.");
  const seeds = new Map<string, Email>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let offset = 0;
  let failed = 0;
  let oversized = 0;
  const threads: GmailThread[] = [];
  for (let pageIndex = 0; pageIndex < 5 && seeds.size < limit; pageIndex++) {
    const page = await source.listEmails(account, limit, offset, cursor);
    for (const email of page.emails) {
      const key = JSON.stringify([
        email.thread !== undefined,
        email.thread ?? email.id,
      ]);
      if (!email.folders.some((f) => excludedFolders.includes(f)))
        seeds.set(key, email);
      if (seeds.size === limit) break;
    }
    offset += page.emails.length;
    if (
      !page.emails.length ||
      (!page.cursor && (cursor || page.emails.length < limit))
    )
      break;
    cursor = page.cursor;
    if (cursor && cursors.has(cursor)) break;
    if (cursor) cursors.add(cursor);
  }
  for (const seed of seeds.values()) {
    try {
      const emails = seed.thread
        ? await source.getThread(account, seed.thread)
        : [seed];
      if (emails.length > 50) {
        oversized++;
        continue;
      }
      threads.push(mapThread(emails, seed, mailbox));
    } catch {
      failed++;
    }
  }
  return { threads, failed, oversized };
}
