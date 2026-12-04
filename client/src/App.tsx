import { useState } from "react";
import { AppLayout } from "./components/layout/AppLayout";
import { auth } from "./features/auth/auth";
import {
  AuthScreen,
  LoginScreen,
  authButtonClass,
} from "./features/auth/LoginScreen";
import { useAuth } from "./features/auth/useAuth";

export default function App() {
  const { configured, session, current, previousUser, retry } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const verified = current && "user" in current ? current.user : undefined;
  const workspaceUser =
    verified ?? (!current && previousUser ? previousUser : undefined);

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
      {workspaceUser && (
        <div
          key={workspaceUser.id}
          className={verified ? "flex h-dvh flex-col" : "hidden"}
        >
          <div className="flex min-h-11 items-center justify-between gap-3 bg-mint-soft px-4 text-sm">
            <p className="py-2 text-muted">Demodata</p>
            {logoutError && (
              <p role="alert" className="text-danger">
                Kunne ikke logge ud. Prøv igen.
              </p>
            )}
            <button
              type="button"
              className="min-h-11 shrink-0 font-semibold text-primary hover:underline"
              onClick={() => void logout()}
              disabled={signingOut}
            >
              {signingOut ? "Logger ud…" : "Log ud"}
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <AppLayout />
          </div>
        </div>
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
