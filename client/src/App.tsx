import { lazy, Suspense, useState } from "react";
import { WorkspaceInbox } from "./features/live/WorkspaceInbox";
import { auth } from "./features/auth/auth";
import {
  AuthScreen,
  LoginScreen,
  authButtonClass,
} from "./features/auth/LoginScreen";
import { useAuth } from "./features/auth/useAuth";

const DemoLayout = lazy(async () => ({
  default: (await import("./components/layout/AppLayout")).AppLayout,
}));

export default function App() {
  const { configured, session, current, retry } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const verified = current && "user" in current ? current.user : undefined;
  const [demoUser, setDemoUser] = useState<string | null>(null);

  async function logout() {
    if (!auth || signingOut) return;
    setSigningOut(true);
    setDemoUser(null);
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
        <div key={verified.id} className="flex h-dvh flex-col">
          <div className="flex min-h-11 items-center justify-between gap-3 bg-mint-soft px-4 text-sm">
            <button
              className="py-2 text-primary"
              onClick={() =>
                setDemoUser(demoUser === verified.id ? null : verified.id)
              }
            >
              {demoUser === verified.id
                ? "Demodata · Tilbage til min indbakke"
                : "Vis demo med fiktive data"}
            </button>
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
            {demoUser === verified.id ? (
              <Suspense fallback={<p role="status">Henter demo…</p>}>
                <DemoLayout />
              </Suspense>
            ) : (
              <WorkspaceInbox
                userId={verified.id}
                token={session.access_token}
                onUnauthorized={retry}
              />
            )}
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
