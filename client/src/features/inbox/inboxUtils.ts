import type { Channel, Conversation } from "../../types/messaging";

import type { InboxScope } from "../../components/layout/navigation";

export type InboxFilter = "priority" | "all" | "unanswered";

export const channelLabels: Record<Channel, string> = {
  email: "E-mail",
  linkedin: "LinkedIn",
  instagram: "Instagram",
  messenger: "Messenger",
  whatsapp: "WhatsApp",
  sms: "SMS",
};

export function latestMessage(conversation: Conversation) {
  return conversation.messages.reduce<
    Conversation["messages"][number] | undefined
  >(
    (latest, message) =>
      !latest || Date.parse(message.sentAt) > Date.parse(latest.sentAt)
        ? message
        : latest,
    undefined,
  );
}

const normalize = (value: string) =>
  value.trim().toLocaleLowerCase("da-DK").normalize("NFC");

export function filterConversations(
  conversations: readonly Conversation[],
  query: string,
  filter: InboxFilter,
  scope: InboxScope = "inbox",
) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return conversations
    .filter((conversation) => {
      if (scope === "needs-reply" && !conversation.needsReply) return false;
      if (scope === "drafts" && !conversation.hasAiDraft) return false;
      if (scope === "processed" && conversation.status !== "resolved") return false;
      if (!["inbox", "needs-reply", "drafts", "processed"].includes(scope) && scope !== conversation.channel) return false;
      if (filter === "priority" && !conversation.isPriority) return false;
      if (filter === "unanswered" && !conversation.needsReply) return false;
      const searchable = normalize(
        [
          conversation.sender.name,
          channelLabels[conversation.channel],
          conversation.channel,
          conversation.subject,
          ...conversation.messages.map((message) => message.body),
        ].join(" "),
      );
      return words.every((word) => searchable.includes(word));
    })
    .sort(
      (a, b) =>
        Date.parse(latestMessage(b)?.sentAt ?? "1970-01-01") -
        Date.parse(latestMessage(a)?.sentAt ?? "1970-01-01"),
    );
}

export function inboxCounts(conversations: readonly Conversation[]) {
  return {
    needsReply: conversations.filter((conversation) => conversation.needsReply)
      .length,
    drafts: conversations.filter((conversation) => conversation.hasAiDraft)
      .length,
  };
}

export function conversationStatus(conversation: Conversation) {
  if (conversation.hasAiDraft) return "AI-udkast klar";
  if (conversation.needsReply) return "Kræver svar";
  return conversation.status === "concept" ? "Koncept" : "Behandlet";
}

const dateKey = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

export function formatTimestamp(sentAt: string, now: string) {
  const date = new Date(sentAt);
  const today = new Date(now);
  if (dateKey(date) === dateKey(today)) {
    return new Intl.DateTimeFormat("da-DK", {
      timeZone: "Europe/Copenhagen",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .format(date)
      .replace(".", ":");
  }
  // Compare calendar days in Copenhagen, including daylight-saving boundaries.
  const [year, month, day] = dateKey(today).split("-").map(Number);
  const yesterday = new Date(Date.UTC(year, month - 1, day - 1, 12));
  if (dateKey(date) === dateKey(yesterday)) return "I går";
  return new Intl.DateTimeFormat("da-DK", {
    timeZone: "Europe/Copenhagen",
    day: "numeric",
    month: "short",
  }).format(date);
}
