import { createClient } from "@supabase/supabase-js";

export type VerifiedUser = { id: string; email: string | null };

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

function createBrowserAuth() {
  if (!url || !key?.startsWith("sb_publishable_")) return null;
  try {
    const projectUrl = new URL(url);
    if (
      projectUrl.protocol !== "https:" ||
      projectUrl.origin !== url.replace(/\/$/, "")
    )
      return null;
    return createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    }).auth;
  } catch {
    return null;
  }
}

export const auth = createBrowserAuth();

export class SessionRejectedError extends Error {}

const verificationTimeoutMs = import.meta.env.PROD ? 90_000 : 8_000;

export async function verifySession(
  token: string,
  signal: AbortSignal,
): Promise<VerifiedUser> {
  const response = await fetch("/api/me", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(verificationTimeoutMs)]),
  });

  if (response.status === 401) throw new SessionRejectedError();
  if (!response.ok) throw new Error("Backend verification failed.");

  const user: unknown = await response.json();
  if (
    !user ||
    typeof user !== "object" ||
    !("id" in user) ||
    typeof user.id !== "string" ||
    !user.id ||
    !("email" in user) ||
    (typeof user.email !== "string" && user.email !== null)
  ) {
    throw new Error("Invalid backend identity response.");
  }
  return { id: user.id, email: user.email };
}
