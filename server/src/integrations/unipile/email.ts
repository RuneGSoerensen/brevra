export function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(): never {
  throw new Error("Invalid email response.");
}

export function identifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 1024 &&
    value.trim() === value &&
    !/[\x00-\x1f\x7f]/.test(value) &&
    value !== "." &&
    value !== ".."
  );
}

function attendees(value: unknown) {
  if (!Array.isArray(value)) return invalid();
  return value.map((person) => {
    if (
      !object(person) ||
      typeof person.email !== "string" ||
      (person.display_name !== undefined &&
        typeof person.display_name !== "string")
    )
      return invalid();
    return {
      email: person.email.trim().toLowerCase(),
      name: person.display_name?.trim(),
    };
  });
}

export function parseEmail(value: unknown) {
  if (
    !object(value) ||
    value.object !== "Email" ||
    !identifier(value.id) ||
    typeof value.body_plain !== "string" ||
    typeof value.subject !== "string" ||
    typeof value.snippet !== "string" ||
    typeof value.is_unread !== "boolean" ||
    typeof value.date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(value.date) ||
    !Number.isFinite(Date.parse(value.date)) ||
    !Array.isArray(value.folders) ||
    !value.folders.every(
      (folder): folder is string => typeof folder === "string",
    ) ||
    (value.thread_id !== undefined && !identifier(value.thread_id))
  )
    return invalid();
  return {
    id: value.id,
    thread: value.thread_id,
    body: value.body_plain || value.snippet,
    subject: value.subject,
    date: value.date,
    unread: value.is_unread,
    folders: value.folders,
    from: attendees(value.from ?? []),
    to: attendees(value.to ?? []),
    replyTo: Array.isArray(value.reply_to)
      ? attendees(value.reply_to)
      : undefined,
    safeHeaders:
      Array.isArray(value.headers) &&
      value.headers.every(
        (h) =>
          object(h) &&
          typeof h.name === "string" &&
          typeof h.value === "string" &&
          !/^(list-|resent-|mailing-list|x-beenthere|precedence|auto-submitted)/i.test(
            h.name.trim(),
          ),
      ),
    cc: attendees(value.cc),
    bcc: attendees(value.bcc),
  };
}
export type Email = ReturnType<typeof parseEmail>;
export const excludedFolders = ["SPAM", "TRASH", "DRAFT"];
