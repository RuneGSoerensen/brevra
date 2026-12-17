import { excludedFolders, identifier, parseEmail } from "./email.js";
import { linkedInSource } from "./linkedin.js";

export type AccountProvider = "google" | "linkedin";
export const channelFor = { google: "email", linkedin: "linkedin" } as const;

const providers = [
  "google",
  "outlook",
  "imap",
  "linkedin",
  "whatsapp",
  "telegram",
  "facebook",
  "instagram",
  "mock",
] as const;
const statuses = [
  "running",
  "paused",
  "disconnected",
  "errored",
  "degraded",
  "partial",
] as const;
const productStatuses = ["running", "disconnected", "errored"] as const;

function member<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return values.some((item) => item === value);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class UnipileError extends Error {}
export class InvalidMailbox extends UnipileError {}

export class Refused extends UnipileError {
  constructor(readonly reason = "refused") {
    super();
  }
}
const sendScope = "https://www.googleapis.com/auth/gmail.send";
const readScope = "https://www.googleapis.com/auth/gmail.readonly";

export function callbackOrigin(value: string | undefined, local = false) {
  const url = value && URL.parse(value);
  if (
    !url ||
    url.origin !== value ||
    (url.protocol !== "https:" &&
      !(
        local &&
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      ))
  )
    throw new UnipileError("Invalid authentication return origin.");
  return url.origin;
}

function malformed(): never {
  throw new UnipileError("Invalid Unipile account-list response.");
}

export interface UnipileAccount {
  id: string;
  provider: (typeof providers)[number];
  status: (typeof statuses)[number];
  products: Record<string, (typeof productStatuses)[number]>;
}

function parseAccount(value: unknown): UnipileAccount {
  if (
    !record(value) ||
    value.object !== "Account" ||
    typeof value.id !== "string" ||
    !/^acc_.+$/.test(value.id) ||
    !member(providers, value.provider) ||
    !member(statuses, value.status) ||
    !record(value.metadata)
  )
    return malformed();

  const raw = value.metadata.products_connection_status;
  const products: UnipileAccount["products"] = Object.create(null);
  if (raw !== undefined) {
    if (!record(raw)) return malformed();
    for (const [product, status] of Object.entries(raw)) {
      if (!member(productStatuses, status)) return malformed();
      products[product] = status;
    }
  }
  return {
    id: value.id,
    provider: value.provider,
    status: value.status,
    products,
  };
}

function httpError(status: number) {
  switch (status) {
    case 401:
      return new UnipileError("Unipile rejected the API credentials.");
    case 403:
      return new UnipileError("Unipile denied account-list permission.");
    case 429:
      return new UnipileError("Unipile rate limit exceeded.");
    default:
      return new UnipileError(`Unipile request failed (HTTP ${status}).`);
  }
}

export function createUnipileClient(
  env = process.env,
  request = fetch,
  timeoutMs = 15_000,
) {
  const key = env.UNIPILE_API_KEY?.trim();
  if (!key) throw new UnipileError("Missing UNIPILE_API_KEY.");
  if (!env.UNIPILE_BASE_URL)
    throw new UnipileError("Missing UNIPILE_BASE_URL.");
  const base = env.UNIPILE_BASE_URL.replace(/\/$/, "");
  if (base !== "https://api.unipile.com/v2")
    throw new UnipileError("Invalid UNIPILE_BASE_URL.");

  const headers = { "X-API-KEY": key, Accept: "application/json" };
  async function requestJson(
    url: URL,
    signal?: AbortSignal,
    body?: object,
  ): Promise<unknown> {
    const deadline = AbortSignal.timeout(timeoutMs);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    try {
      const response = await request(url, {
        method: body ? "POST" : "GET",
        headers: body
          ? { ...headers, "Content-Type": "application/json" }
          : headers,
        body: body && JSON.stringify(body),
        redirect: "error",
        signal: combined,
      });
      if (!response.ok) {
        if (
          body &&
          url.pathname.endsWith("/send") &&
          [400, 401, 403, 429].includes(response.status)
        ) {
          const e: unknown = await response.json();
          if (
            record(e) &&
            e.object === "Error" &&
            typeof e.type === "string" &&
            e.status === response.status &&
            [
              "400:api/invalid_parameters",
              "401:api/missing_authorization",
              "401:api/expired_authorization",
              "403:api/insufficient_permissions",
              "429:api/too_many_requests",
            ].includes(response.status + ":" + e.type)
          )
            throw new Refused(e.type);
        } else await response.body?.cancel();
        throw httpError(response.status);
      }
      return await response.json();
    } catch (error) {
      if (combined.aborted)
        throw new UnipileError(
          signal?.aborted
            ? "Unipile request cancelled."
            : "Unipile request timed out.",
        );
      if (error instanceof SyntaxError) return malformed();
      if (error instanceof UnipileError) throw error;
      throw new UnipileError("Could not reach Unipile or read its response.");
    }
  }

  function accountPath(id: string) {
    if (!/^acc_[A-Za-z0-9_-]+$/.test(id))
      throw new UnipileError("Invalid configured account ID.");
    return encodeURIComponent(id);
  }

  async function gmailAccount(id: string, signal?: AbortSignal) {
    const raw = await requestJson(
      new URL(base + "/accounts/" + accountPath(id)),
      signal,
    );
    const account = parseAccount(raw);
    if (
      !record(raw) ||
      account.id !== id ||
      account.provider !== "google" ||
      typeof raw.is_locked !== "boolean" ||
      typeof raw.name !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.name.trim())
    )
      throw new InvalidMailbox(
        "Google mailbox identity could not be verified.",
      );

    // A single-product response may omit the map. Require an explicit mail grant
    // before treating the aggregate status as Gmail's status in that case.
    const grants =
      typeof raw.oauth_scope === "string"
        ? raw.oauth_scope.split(/[,\s]+/)
        : [];
    const readable = grants.some((scope) =>
      [
        readScope,
        "https://www.googleapis.com/auth/gmail.modify",
        "https://mail.google.com/",
      ].includes(scope),
    );
    const gmail =
      record(raw.metadata) &&
      raw.metadata.products_connection_status === undefined &&
      readable
        ? account.status
        : account.products.gmail;
    const status =
      raw.is_locked || account.status === "paused"
        ? "paused"
        : gmail === "disconnected"
          ? "reauth_required"
          : gmail === "errored"
            ? "unavailable"
            : gmail === "running" && (raw.oauth_scope === undefined || readable)
              ? "active"
              : "ineligible";
    return {
      mailbox: raw.name.trim().toLowerCase(),
      status,
      ...(readable && grants.includes(sendScope) && { canSend: true }),
    };
  }

  return {
    gmailAccount,
    async sendEmail(
      account: string,
      to: string,
      reference: string,
      subject: string,
      text: string,
    ) {
      const raw = await requestJson(
        new URL(base + "/" + accountPath(account) + "/emails/send"),
        undefined,
        {
          to: [{ email: to }],
          reply_to_provider_id: reference,
          subject,
          plain_text: text,
        },
      );
      if (!record(raw) || raw.object !== "EmailSent" || !identifier(raw.id))
        throw new UnipileError();
      return raw.id;
    },
    async sendLinkedIn(account: string, chat: string, text: string) {
      if (!identifier(chat)) throw new UnipileError();
      const raw = await requestJson(
        new URL(
          base +
            "/" +
            accountPath(account) +
            "/chats/" +
            encodeURIComponent(chat) +
            "/messages/send",
        ),
        undefined,
        { text },
      );
      if (
        !record(raw) ||
        raw.object !== "MessageSent" ||
        !identifier(raw.message_id)
      )
        throw new UnipileError();
      return raw.message_id;
    },
    linkedin: linkedInSource(
      async (id) => {
        const url = new URL(base + "/accounts/" + accountPath(id));
        const raw = await requestJson(url);
        return { raw, account: parseAccount(raw) };
      },
      (id, path, query) => {
        const url = new URL(base + "/" + accountPath(id) + path);
        url.search = new URLSearchParams(query).toString();
        return requestJson(url);
      },
    ),
    async hostedLink(
      state: string,
      expires: Date,
      accountId?: string,
      provider: AccountProvider = "google",
      signal?: AbortSignal,
      upgrade = false,
    ) {
      const redirect =
        callbackOrigin(env.UNIPILE_CALLBACK_ORIGIN) +
        "/api/webhooks/unipile/return" +
        (provider === "linkedin" ? "/linkedin" : "");
      callbackOrigin(env.BREVRA_FRONTEND_ORIGIN, true);
      const result = await requestJson(new URL(base + "/auth/link"), signal, {
        expires_on: expires.toISOString(),
        redirect_uri: redirect,
        state,
        config:
          provider === "linkedin"
            ? {
                linkedin: {
                  products: ["classic"],
                  allow_product_selection: false,
                },
              }
            : {
                google: {
                  oauth_scope: [
                    "openid",
                    "email",
                    readScope,
                    ...(upgrade ? [sendScope] : []),
                  ],
                },
              },
        ...(accountId === undefined
          ? { providers: [provider] }
          : { account_id: accountPath(accountId) }),
      });
      if (
        !record(result) ||
        result.object !== "HostedAuthLink" ||
        typeof result.link !== "string"
      )
        throw new UnipileError("Invalid Hosted Auth response.");
      const url = URL.parse(result.link);
      if (
        !url ||
        url.protocol !== "https:" ||
        url.origin !== "https://auth.unipile.com" ||
        url.username ||
        url.password ||
        (url.pathname === "/" && !url.search)
      )
        throw new UnipileError("Invalid Hosted Auth URL.");
      return url.href;
    },
    async getEmail(account: string, id: string) {
      if (!identifier(id)) throw Error("Invalid email ID.");
      const email = parseEmail(
        await requestJson(
          new URL(
            base +
              "/" +
              accountPath(account) +
              "/emails/" +
              encodeURIComponent(id),
          ),
        ),
      );
      if (email.id !== id) throw Error("Email identity mismatch.");
      return email;
    },
    async gmailIdentity(id: string, signal?: AbortSignal) {
      const { mailbox, status } = await gmailAccount(id, signal);
      if (status !== "active")
        throw new UnipileError(
          "Configured Google mailbox is unavailable or its identity could not be verified.",
        );
      return mailbox;
    },
    async listEmails(
      id: string,
      limit: number,
      offset: number,
      cursor?: string,
      signal?: AbortSignal,
    ) {
      const url = new URL(base + "/" + accountPath(id) + "/emails");
      // Unipile's cursor already carries the page size and folder filter.
      if (cursor) url.searchParams.set("cursor", cursor);
      else {
        url.searchParams.set("limit", String(limit));
        url.searchParams.set("exclude_folder", excludedFolders.join(","));
        if (offset > 0) url.searchParams.set("offset", String(offset));
      }
      const page = await requestJson(url, signal);
      if (
        !record(page) ||
        !Array.isArray(page.data) ||
        page.data.length > limit ||
        (page.next_cursor != null && typeof page.next_cursor !== "string")
      )
        throw new UnipileError("Invalid email page.");
      return {
        emails: page.data.map(parseEmail),
        cursor: page.next_cursor || undefined,
      };
    },
    async getThread(id: string, thread: string, signal?: AbortSignal) {
      if (!identifier(thread))
        throw new UnipileError("Invalid thread identifier.");
      const raw = await requestJson(
        new URL(
          base +
            "/" +
            accountPath(id) +
            "/threads/" +
            encodeURIComponent(thread),
        ),
        signal,
      );
      if (
        !record(raw) ||
        raw.object !== "Thread" ||
        raw.id !== thread ||
        !Array.isArray(raw.emails)
      )
        throw new UnipileError("Invalid thread response.");
      return raw.emails.map(parseEmail);
    },
    async listAccounts(signal?: AbortSignal): Promise<UnipileAccount[]> {
      const deadline = AbortSignal.timeout(timeoutMs);
      const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
      const accounts: UnipileAccount[] = [];
      try {
        const limit = 20;
        for (let offset = 0; ; offset += limit) {
          combined.throwIfAborted();
          const url = new URL(base + "/accounts/");
          url.searchParams.set("limit", String(limit));
          url.searchParams.set("offset", String(offset));
          const page = await requestJson(url, combined);
          if (
            !record(page) ||
            page.object !== "Accounts" ||
            !Array.isArray(page.data) ||
            typeof page.has_more !== "boolean" ||
            (page.has_more && !page.data.length)
          )
            return malformed();
          for (const account of page.data) accounts.push(parseAccount(account));
          if (!page.has_more) return accounts;
        }
      } catch (error) {
        if (combined.aborted)
          throw new UnipileError(
            signal?.aborted
              ? "Unipile request cancelled."
              : "Unipile request timed out.",
          );
        if (error instanceof UnipileError) throw error;
        if (error instanceof SyntaxError) return malformed();
        throw new UnipileError("Could not reach Unipile or read its response.");
      }
    },
  };
}
