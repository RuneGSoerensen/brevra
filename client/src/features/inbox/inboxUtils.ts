import type { Summary } from "../live/api";

export type InboxFilter = "priority" | "all" | "unanswered";

export const channelLabels: Record<Summary["channel"], string> = {
  email: "E-mail",
  linkedin: "LinkedIn",
};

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
