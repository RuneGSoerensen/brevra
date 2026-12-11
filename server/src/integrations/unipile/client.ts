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

  return {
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
          const response = await request(url, {
            method: "GET",
            headers: { "X-API-KEY": key, Accept: "application/json" },
            redirect: "error",
            signal: combined,
          });
          if (!response.ok) {
            await response.body?.cancel();
            throw httpError(response.status);
          }
          const page: unknown = await response.json();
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
