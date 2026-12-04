import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RequestHandler } from "express";
import { loadEnvFile } from "node:process";

type VerifiedUser = { id: string; email: string | null };
export type VerifyAccessToken = (token: string) => Promise<VerifiedUser | null>;

declare global {
  namespace Express {
    interface Request {
      authUser?: VerifiedUser;
    }
  }
}

let supabase: SupabaseClient | undefined;

function getAuthClient(): SupabaseClient {
  if (supabase) return supabase;

  try {
    loadEnvFile(new URL("../.env", import.meta.url));
  } catch (error) {
    if (
      !(
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "ENOENT"
      )
    ) {
      throw new Error("Could not load server/.env for Supabase Auth.");
    }
  }

  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key || !key.startsWith("sb_publishable_")) {
    throw new Error(
      "Configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in server/.env.",
    );
  }
  const projectUrl = new URL(url);
  if (
    projectUrl.protocol !== "https:" ||
    projectUrl.origin !== url.replace(/\/$/, "")
  ) {
    throw new Error("SUPABASE_URL must be an HTTPS project URL.");
  }

  supabase = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, signal: AbortSignal.timeout(5_000) }),
    },
  });
  return supabase;
}

const verifyWithSupabase: VerifyAccessToken = async (token) => {
  const { data, error } = await getAuthClient().auth.getUser(token);
  if (error) {
    if (
      error.status === 401 ||
      error.status === 403 ||
      error.code === "bad_jwt" ||
      error.code === "session_not_found" ||
      error.code === "user_not_found"
    ) {
      return null;
    }
    throw new Error("Supabase Auth could not verify the access token.");
  }
  return data.user
    ? { id: data.user.id, email: data.user.email ?? null }
    : null;
};

export function requireAuth(
  verify: VerifyAccessToken = verifyWithSupabase,
): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(
      req.get("authorization") ?? "",
    )?.[1];
    if (!token) {
      res
        .set("WWW-Authenticate", "Bearer")
        .status(401)
        .json({ error: "Unauthorized" });
      return;
    }

    let user: VerifiedUser | null;
    try {
      user = await verify(token);
    } catch {
      console.error(
        "Access token verification unavailable. Check Supabase Auth configuration and service status.",
      );
      res.status(503).json({ error: "Authentication unavailable" });
      return;
    }

    if (!user) {
      res
        .set("WWW-Authenticate", 'Bearer error="invalid_token"')
        .status(401)
        .json({ error: "Unauthorized" });
      return;
    }

    req.authUser = user;
    next();
  };
}
