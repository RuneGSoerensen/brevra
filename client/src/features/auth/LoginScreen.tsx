import { useState, type FormEvent, type ReactNode } from "react";
import { Brand } from "../../components/layout/Brand";
import { auth } from "./auth";

export function AuthScreen({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-workspace px-4 py-8">
      <section className="w-full max-w-[410px] overflow-hidden rounded-2xl border border-line bg-white shadow-selected">
        <div className="bg-deep px-6 py-5 text-white sm:px-8">
          <Brand />
        </div>
        <div className="px-6 py-7 sm:px-8">{children}</div>
      </section>
    </main>
  );
}

const fieldClass =
  "mt-1.5 w-full rounded-lg border border-line bg-panel px-3 py-2.5 text-ink";
export const authButtonClass =
  "min-h-11 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-white hover:bg-deep-active disabled:opacity-60";

export function LoginScreen() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setPending(true);
    setError("");
    try {
      const { error: signInError } = await auth.signInWithPassword({
        email: String(values.get("email")).trim(),
        password: String(values.get("password")),
      });
      if (signInError) {
        setError(
          signInError.code === "invalid_credentials"
            ? "E-mail eller adgangskode er forkert."
            : "Du kunne ikke logge ind. Kontrollér dine oplysninger, og prøv igen.",
        );
      } else {
        form.reset();
      }
    } catch {
      setError("Login er ikke tilgængeligt lige nu. Prøv igen om lidt.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthScreen>
      <h1 className="text-2xl font-semibold">Log ind</h1>
      <form
        className="mt-6 grid gap-4"
        onSubmit={(event) => void signIn(event)}
        aria-busy={pending}
      >
        <label className="text-sm font-medium">
          E-mail
          <input
            className={fieldClass}
            type="email"
            name="email"
            autoComplete="username"
            required
          />
        </label>
        <label className="text-sm font-medium">
          Adgangskode
          <input
            className={fieldClass}
            type="password"
            name="password"
            autoComplete="current-password"
            required
          />
        </label>
        {error && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        <button className={authButtonClass} type="submit" disabled={pending}>
          {pending ? "Logger ind…" : "Log ind"}
        </button>
      </form>
    </AuthScreen>
  );
}
