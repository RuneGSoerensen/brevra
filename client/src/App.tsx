import { useState } from "react";
import { WorkspaceInbox } from "./features/live/WorkspaceInbox";
import { auth } from "./features/auth/auth";
import {
  AuthScreen,
  LoginScreen,
  authButtonClass,
} from "./features/auth/LoginScreen";
import { useAuth } from "./features/auth/useAuth";

export default function App() {
  const { configured, session, current, retry } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const verified = current && "user" in current ? current.user : undefined;

  async function logout() {
    if (!auth || signingOut) return;
    setSigningOut(true);
    setLogoutError(false);
    try {
      const { error } = await auth.signOut({ scope: "local" });
      setLogoutError(Boolean(error));
    } catch {
      setLogoutError(true);
    } finally {
      setSigningOut(false);
    }
  }

  if (!configured) {
    return (
      <AuthScreen>
        <p role="alert">Login er ikke konfigureret.</p>
      </AuthScreen>
    );
  }
  if (session === null) return <LoginScreen />;

  return (
    <>
      {verified && session && (
        <WorkspaceInbox
          key={verified.id}
          userId={verified.id}
          token={session.access_token}
          onUnauthorized={retry}
          logoutControl={
            <>
              {logoutError && (
                <p role="alert" className="text-xs">
                  Kunne ikke logge ud. Prøv igen.
                </p>
              )}
              <button
                type="button"
                className="flex min-h-11 shrink-0 items-center gap-[9px] rounded-xl px-2.5 text-sm font-semibold text-primary hover:bg-mint-soft disabled:opacity-60 in-[aside]:text-sidebar-text in-[aside]:text-xs in-[aside]:hover:bg-deep-active"
                onClick={() => void logout()}
                disabled={signingOut}
              >
                <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M10 12h11m-4-4 4 4-4 4" />
                </svg>
                {signingOut ? "Logger ud…" : "Log ud"}
              </button>
            </>
          }
        />
      )}
      {!verified && (
        <AuthScreen>
          {current && "error" in current ? (
            <>
              <p role="alert" className="text-sm text-danger">
                {current.error}
              </p>
              {logoutError && (
                <p role="alert" className="mt-2 text-sm text-danger">
                  Kunne ikke logge ud. Prøv igen.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-3">
                {!current.rejected && (
                  <button className={authButtonClass} onClick={retry}>
                    Prøv igen
                  </button>
                )}
                <button
                  className={authButtonClass}
                  onClick={() => void logout()}
                  disabled={signingOut}
                >
                  {signingOut ? "Logger ud…" : "Log ud"}
                </button>
              </div>
            </>
          ) : (
            <p role="status">Kontrollerer din session…</p>
          )}
        </AuthScreen>
      )}
    </>
  );
}
