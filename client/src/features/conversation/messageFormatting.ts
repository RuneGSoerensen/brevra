const timeZone = "Europe/Copenhagen";

export function messageDayKey(sentAt: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(sentAt));
}

export function messageDayLabel(sentAt: string, now: string) {
  const key = messageDayKey(sentAt);
  if (key === messageDayKey(now)) return "I dag";
  const [year, month, day] = messageDayKey(now).split("-").map(Number);
  const yesterday = new Date(Date.UTC(year, month - 1, day - 1, 12));
  if (key === messageDayKey(yesterday.toISOString())) return "I går";
  return new Intl.DateTimeFormat("da-DK", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(sentAt));
}

export function messageTime(sentAt: string) {
  return new Intl.DateTimeFormat("da-DK", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date(sentAt))
    .replace(".", ":");
}
