import type { AiPreferences } from "../../types/ai";

export type ReplySuggestion = AiPreferences & {
  id: string;
  version: number;
  status: "available" | "approved";
  editedAt: string | null;
  approvedAt: string | null;
  outdated: boolean;
  conversationId: string;
  basedOnMessageId: string;
  text: string;
  generatedAt: string;
};

export type Workspace = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};
export type Summary = {
  id: string;
  subject: string | null;
  status: "open" | "resolved";
  isUnread: boolean;
  isPriority: boolean;
  needsReply: boolean;
  contactId: string;
  contactDisplayName: string | null;
  connectedAccountId: string;
  canSend?: boolean;
  needsSendPermission?: boolean;
  channel: "email" | "linkedin";
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type HistoryMessage = {
  id: string;
  conversationId: string;
  sendRequestId?: string;
  attempt?: number;
  uncertain?: boolean;
  direction: "incoming" | "outgoing";
  body: string;
  status: "received" | "pending" | "sent" | "failed";
  sentAt: string | null;
  createdAt: string;
};
export const pageSize = 25;
export type GmailRecovery = { id: string; displayName: string };
export type ConnectionRequest =
  | { provider: ConnectedAccount["provider"] }
  | { upgrade: string }
  | { reconnect: string }
  | { retry: string };
export type SendInput = { sendRequestId: string } & (
  | { text: string }
  | { draftId: string; version: number }
  | { retryAttempt: number }
);
export type ConnectedAccount = {
  canSend: boolean;
  sendingEnabled: boolean;
  id: string;
  provider: "google" | "linkedin";
  displayName: string;
  status:
    | "active"
    | "reauth_required"
    | "paused"
    | "unavailable"
    | "disconnected";
  sync: "importing" | "ready" | "failed";
};
export type ConnectionStatus =
  | "pending"
  | "verifying"
  | "connected"
  | "expired"
  | "failed";
export type ConversationUpdate = Partial<
  Pick<Summary, "isUnread" | "isPriority" | "needsReply" | "status">
>;

export class SendRejected extends Error {}
export class DraftConflict extends Error {}
export type DraftChange = { version: number; text?: string };
export type EditBuffer = { id: string; version: number; text: string };

export function inboxApi(token: string, onUnauthorized: () => void) {
  async function request<T>(
    path: string,
    signal: AbortSignal,
    body?:
      | { name: string }
      | ConversationUpdate
      | AiPreferences
      | DraftChange
      | SendInput,
    method = "GET",
  ): Promise<T> {
    async function unauthorized(): Promise<never> {
      if (!signal.aborted) onUnauthorized();
      throw new Error("Din session er udløbet. Log ind igen.");
    }
    if (!token) return unauthorized();
    let response: Response;
    try {
      response = await fetch("/api/workspaces" + path, {
        method,
        cache: "no-store",
        redirect: "error",
        signal,
        headers: {
          Authorization: "Bearer " + token,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error("Kunne ikke kontakte Brevra. Kontrollér forbindelsen.");
    }
    if (path.endsWith("/send") && !response.ok && response.status !== 401) {
      if (![403, 409, 422, 429].includes(response.status)) throw new Error();
      throw new SendRejected(
        response.status === 409
          ? "Samtalen eller udkastet er ændret. Gennemgå samtalen igen og opret et nyt svar."
          : response.status === 403
            ? "Kontrollér afsendelsestilladelsen under Indstillinger > Forbundne konti."
            : response.status === 422
              ? "Kun entydige en-til-en-samtaler understøttes."
              : "For mange forsøg. Vent et minut.",
      );
    }
    if (response.status === 401) return unauthorized();
    if (response.status === 409 && path.includes("/ai/"))
      throw new DraftConflict(
        "Udkastet eller samtalen er ændret. Hent den seneste version.",
      );
    if (path.endsWith("/ai/generate")) {
      if (response.status === 422)
        throw new Error("Der er ingen modtaget besked at svare på.");
      if (response.status === 429)
        throw new Error(
          "AI-assistenten er optaget. Vent et minut, og prøv igen.",
        );
      if (response.status === 503)
        throw new Error("AI-assistenten er ikke tilgængelig i øjeblikket.");
      if (response.status === 504)
        throw new Error("Det tog for lang tid at generere et svar. Prøv igen.");
    }
    if (response.status === 429)
      throw new Error("For mange forsøg. Vent 10 minutter, og prøv igen.");
    if (response.status === 404)
      throw new Error(
        "Indholdet findes ikke længere, eller du mangler adgang.",
      );
    if (!response.ok) throw new Error("Anmodningen mislykkedes. Prøv igen.");
    try {
      return (await response.json()) as T;
    } catch {
      throw new Error("Serveren returnerede et ugyldigt svar.");
    }
  }
  const conversations = (w: string) =>
    "/" + encodeURIComponent(w) + "/conversations";
  const detail = (w: string, c: string) =>
    conversations(w) + "/" + encodeURIComponent(c);
  const page = (offset: number) => `?limit=${pageSize}&offset=${offset}`;
  const accounts = (w: string) => "/" + encodeURIComponent(w) + "/accounts";
  function connectionPath(target: ConnectionRequest) {
    if ("upgrade" in target)
      return "/" + encodeURIComponent(target.upgrade) + "/allow-send";
    if ("retry" in target)
      return "/connections/" + encodeURIComponent(target.retry) + "/retry";
    if ("reconnect" in target)
      return "/" + encodeURIComponent(target.reconnect) + "/reconnect";
    return target.provider === "linkedin" ? "/linkedin/connect" : "/connect";
  }
  return {
    send: (w: string, c: string, input: SendInput, signal: AbortSignal) =>
      request<{ status: "pending" | "sent" | "failed"; uncertain?: boolean }>(
        detail(w, c) + "/send",
        signal,
        input,
        "POST",
      ),
    draft: (w: string, c: string, signal: AbortSignal) =>
      request<ReplySuggestion | null>(detail(w, c) + "/ai/draft", signal),
    changeDraft: (
      w: string,
      c: string,
      id: string,
      action: "edit" | "approve" | "discard",
      body: DraftChange,
      signal: AbortSignal,
    ) =>
      request<ReplySuggestion | null>(
        detail(w, c) +
          "/ai/drafts/" +
          encodeURIComponent(id) +
          (action === "edit" ? "" : "/" + action),
        signal,
        body,
        action === "edit" ? "PATCH" : "POST",
      ),
    generateReply: (
      w: string,
      c: string,
      preferences: AiPreferences & { draftId?: string; version?: number },
      signal: AbortSignal,
    ) =>
      request<ReplySuggestion>(
        detail(w, c) + "/ai/generate",
        signal,
        preferences,
        "POST",
      ),
    accounts: (w: string, signal: AbortSignal) =>
      request<ConnectedAccount[]>(accounts(w), signal),
    recoveries: (w: string, signal: AbortSignal) =>
      request<GmailRecovery[]>(accounts(w) + "/recoveries", signal),
    connect: (w: string, signal: AbortSignal, target: ConnectionRequest) =>
      request<{ connectionId: string; url: string }>(
        accounts(w) + connectionPath(target),
        signal,
        undefined,
        "POST",
      ),
    connection: (w: string, id: string, signal: AbortSignal) =>
      request<{
        status: ConnectionStatus;
        provider: ConnectedAccount["provider"];
      }>(accounts(w) + "/connections/" + encodeURIComponent(id), signal),
    workspaces: (signal: AbortSignal) => request<Workspace[]>("", signal),
    create: (name: string, signal: AbortSignal) =>
      request<Workspace>("", signal, { name }, "POST"),
    updateConversation: (
      w: string,
      c: string,
      patch: ConversationUpdate,
      signal: AbortSignal,
    ) => request<Summary>(detail(w, c), signal, patch, "PATCH"),
    conversations: (
      w: string,
      offset: number,
      signal: AbortSignal,
      channel?: Summary["channel"],
    ) =>
      request<Summary[]>(
        conversations(w) +
          page(offset) +
          (channel ? "&channel=" + channel : ""),
        signal,
      ),
    detail: (w: string, c: string, signal: AbortSignal) =>
      request<Summary>(detail(w, c), signal),
    messages: (w: string, c: string, offset: number, signal: AbortSignal) =>
      request<HistoryMessage[]>(
        detail(w, c) + "/messages" + page(offset) + "&newest=true",
        signal,
      ),
  };
}
export type InboxApi = ReturnType<typeof inboxApi>;

export function selectedWorkspace(rows: Workspace[], preferred: string | null) {
  return rows.find((row) => row.id === preferred) ?? rows[0];
}
export function displaySummary(row: Summary) {
  return {
    name: row.contactDisplayName?.trim() || "Ukendt kontakt",
    subject:
      row.channel === "linkedin"
        ? "Direkte besked"
        : row.subject?.trim() || "Uden emne",
    preview: row.lastMessagePreview ?? "Ingen beskeder endnu",
    activity: row.lastMessageAt ?? row.createdAt,
  };
}
