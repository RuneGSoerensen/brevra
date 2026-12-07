import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import {
  auth,
  SessionRejectedError,
  verifySession,
  type VerifiedUser,
} from "./auth";

type Verification =
  | { token: string; attempt: number; user: VerifiedUser }
  | { token: string; attempt: number; error: string; rejected: boolean };

export function useAuth() {
  const [session, setSession] = useState<Session | null>();
  const [verification, setVerification] = useState<Verification>();
  const [attempt, retry] = useState(0);
  const token = session?.access_token;
  const expiresAt = session?.expires_at;
  const reverify = useCallback(() => retry((value) => value + 1), []);

  useEffect(() => {
    if (!auth) return;
    const {
      data: { subscription },
    } = auth.onAuthStateChange((_event, nextSession) => {
      // Supabase emits INITIAL_SESSION after reading storage, then refresh and logout events.
      setSession(nextSession);
      if (!nextSession) setVerification(undefined);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!token || !expiresAt) return;
    const timer = window.setTimeout(
      () => retry((value) => value + 1),
      Math.max(0, expiresAt * 1_000 - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [token, expiresAt]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    async function verify(accessToken: string) {
      try {
        const user = await verifySession(accessToken, controller.signal);
        if (!controller.signal.aborted)
          setVerification({ token: accessToken, attempt, user });
      } catch (error) {
        if (controller.signal.aborted) return;
        const rejected = error instanceof SessionRejectedError;
        setVerification({
          token: accessToken,
          attempt,
          rejected,
          error: rejected
            ? "Din session kunne ikke bekræftes. Log ud, og log ind igen."
            : "Brevra kunne ikke bekræfte din session. Prøv igen om lidt.",
        });
      }
    }
    void verify(token);
    return () => controller.abort();
  }, [token, attempt]);

  const current =
    verification &&
    verification.token === token &&
    verification.attempt === attempt
      ? verification
      : undefined;

  return {
    configured: Boolean(auth),
    session,
    current,
    // Keep an already verified workspace mounted but hidden during same-user refresh.
    previousUser:
      session &&
      verification &&
      "user" in verification &&
      verification.user.id === session.user.id
        ? verification.user
        : undefined,
    retry: reverify,
  };
}
