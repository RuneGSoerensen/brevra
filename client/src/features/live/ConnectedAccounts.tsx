import { useEffect, useRef, useState } from "react";
import type {
  ConnectionRequest,
  ConnectionStatus,
  ConnectedAccount,
  GmailRecovery,
  InboxApi,
} from "./api";

const labels = {
  active: "Forbundet",
  reauth_required: "Login påkrævet",
  unavailable: "Midlertidigt utilgængelig",
  paused: "Sat på pause",
  disconnected: "Afbrudt",
};
const syncLabels = {
  importing: "Synkroniserer…",
  ready: "Klar",
  failed: "Synkronisering mislykkedes",
};
const messages = {
  pending: "Forbinder… Vi venter på bekræftelse.",
  verifying: "Forbinder… Vi bekræfter kontoen.",
  expired: "Linket er udløbet. Prøv igen.",
  failed: "Vi kunne ikke bekræfte kontoen. Prøv igen.",
  duplicate:
    "Denne konto er allerede tilknyttet hos Unipile. Se nedenfor, om du kan færdiggøre forbindelsen.",
  cancelled: "Forbindelsen blev afbrudt. Prøv igen.",
};
const secondary =
  "rounded-lg bg-mint-soft px-3 py-2 font-semibold text-primary hover:underline disabled:opacity-50";

type Outcome = ConnectionStatus | "duplicate" | "cancelled";

export function ConnectedAccounts({
  workspace,
  userId,
  api,
  onImported,
  navigate = (url) => window.location.assign(url),
}: {
  workspace: string;
  userId: string;
  api: InboxApi;
  onImported: () => void;
  navigate?: (url: string) => void;
}) {
  const key = "brevra.connection." + userId + "." + workspace;
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [returned] = useState(
    () =>
      /^#(?:gmail|linkedin)=(pending|duplicate|cancelled)$/.exec(
        location.hash,
      )?.[1],
  );
  const [request, reload] = useState(returned ? 1 : 0);
  const [rows, setRows] = useState<ConnectedAccount[]>();
  const [provider, setProvider] = useState<ConnectedAccount["provider"]>();
  const [recoveries, setRecoveries] = useState<GmailRecovery[]>([]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [outcome, setOutcome] = useState<Outcome | undefined>(
    returned === "duplicate" || returned === "cancelled" ? returned : undefined,
  );
  const importing = useRef(new Set<string>());
  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      pending.current = null;
      setBusy(false);
      if (dialog.current?.open) reload((n) => n + 1);
    }
    window.addEventListener("pageshow", restore);
    if (returned) {
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
      dialog.current?.showModal();
      try {
        sessionStorage.removeItem("brevra.connection.workspace." + userId);
        if (returned !== "pending") sessionStorage.removeItem(key);
      } catch {
        // The list remains available even if tab storage is blocked.
      }
    }
    return () => {
      pending.current?.abort();
      window.removeEventListener("pageshow", restore);
    };
  }, [returned, key, userId]);

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    let checkedAccounts: string | undefined;
    async function check() {
      try {
        let id: string | null = null;
        try {
          id = sessionStorage.getItem(key);
        } catch {
          // No locally tracked authorization.
        }
        const connection = id
          ? await api.connection(workspace, id, signal)
          : undefined;
        const status = connection?.status;
        if (signal.aborted) return;
        const waiting = status === "pending" || status === "verifying";
        if (status) {
          setProvider(connection.provider);
          setOutcome(status);
          if (!waiting) sessionStorage.removeItem(key);
        }
        const accounts = await api.accounts(workspace, signal);
        if (signal.aborted) return;
        setRows(accounts);
        setFailure("");
        if (
          accounts.some(
            (a) => a.sync === "ready" && importing.current.has(a.id),
          ) ||
          (status === "connected" &&
            !accounts.some((a) => a.sync === "importing"))
        )
          onImported();
        importing.current = new Set(
          accounts.filter((a) => a.sync === "importing").map((a) => a.id),
        );
        const accountIds = accounts.map((a) => a.id).join(",");
        if (
          !waiting &&
          !importing.current.size &&
          dialog.current?.open &&
          (checkedAccounts !== accountIds || status === "failed")
        ) {
          const options = await api.recoveries(workspace, signal);
          if (signal.aborted) return;
          checkedAccounts = accountIds;
          setRecoveries(options);
        }
        if (waiting || importing.current.size) {
          timer = window.setTimeout(check, 3000);
        } else if (dialog.current?.open && !document.hidden) {
          timer = window.setTimeout(check, 15000);
        }
      } catch {
        if (!signal.aborted) setFailure("Kunne ikke hente kontostatus.");
      }
    }
    function refreshOnReturn() {
      if (!document.hidden && dialog.current?.open) reload((n) => n + 1);
    }
    document.addEventListener("visibilitychange", refreshOnReturn);
    void check();
    return () => {
      document.removeEventListener("visibilitychange", refreshOnReturn);
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [api, workspace, key, request, onImported]);

  async function connect(target: ConnectionRequest) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailure("");
    setOutcome(undefined);
    try {
      const result = await api.connect(workspace, controller.signal, target);
      if (controller.signal.aborted) return;
      const url = URL.parse(result.url);
      if (
        !url ||
        url.protocol !== "https:" ||
        url.origin !== "https://auth.unipile.com" ||
        url.username ||
        url.password
      )
        throw Error("Ugyldigt loginlink.");
      try {
        sessionStorage.setItem(key, result.connectionId);
        sessionStorage.setItem(
          "brevra.connection.workspace." + userId,
          workspace,
        );
      } catch {
        throw Error("Tillad lagring i browseren for at forbinde kontoen.");
      }
      navigate(url.href);
    } catch (error) {
      if (!controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
        setFailure(
          error instanceof Error
            ? error.message
            : "Kunne ikke oprette forbindelsen.",
        );
      }
    }
  }

  return (
    <>
      <button
        className="min-h-10 font-semibold text-primary hover:underline"
        aria-haspopup="dialog"
        onClick={() => {
          dialog.current?.showModal();
          reload((n) => n + 1);
        }}
      >
        Forbundne konti
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="accounts-title"
        className="m-auto max-h-[90dvh] w-[min(32rem,94vw)] overflow-auto rounded-2xl bg-white text-sm text-ink shadow-card backdrop:bg-deep/50"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id="accounts-title" className="text-xl font-semibold">
            Forbundne konti
          </h2>
          <button className={secondary} onClick={() => dialog.current?.close()}>
            Luk
          </button>
        </header>
        <div className="grid gap-4 p-5">
          <div aria-live="polite" className="grid gap-3">
            {busy && <p>Forbinder…</p>}
            {outcome && (
              <p className="rounded-lg bg-panel p-3">
                {outcome === "connected"
                  ? (provider === "linkedin" ? "LinkedIn" : "Gmail") +
                    "-kontoen er forbundet."
                  : messages[outcome]}
              </p>
            )}
            {failure && (
              <div role="alert">
                <p className="mb-2 text-danger">{failure}</p>
                <button
                  className={secondary}
                  onClick={() => reload((n) => n + 1)}
                >
                  Prøv igen
                </button>
              </div>
            )}
            {!rows && !failure && <p>Henter konti…</p>}
            {rows?.length === 0 && !recoveries.length && !outcome && (
              <p>Der er endnu ingen konti i dette arbejdsområde.</p>
            )}
            {rows?.map((row) => (
              <article
                key={row.id}
                className="grid justify-items-start gap-2 rounded-xl border border-line p-4"
              >
                <h3 className="max-w-full font-semibold wrap-anywhere">
                  {row.provider === "linkedin" ? "LinkedIn" : "Gmail"} ·{" "}
                  {row.displayName}
                </h3>
                <p
                  className={
                    row.status === "active" ? "text-primary" : "text-muted"
                  }
                >
                  {labels[row.status]}
                  {row.status === "active" && " · " + syncLabels[row.sync]}
                </p>
                {row.canSend && <p>Afsendelse tilladt</p>}
                {row.sendingEnabled &&
                  row.provider === "google" &&
                  row.status === "active" &&
                  !row.canSend && (
                    <>
                      <p>
                        Gmail kræver ekstra adgang for at sende svar. Du
                        beholder læseadgang.
                      </p>
                      <button
                        disabled={busy}
                        className={secondary}
                        onClick={() => void connect({ upgrade: row.id })}
                      >
                        Tillad afsendelse
                      </button>
                    </>
                  )}
                {row.status === "reauth_required" && (
                  <button
                    disabled={busy}
                    className={secondary}
                    onClick={() => void connect({ reconnect: row.id })}
                  >
                    Genopret forbindelse
                  </button>
                )}
              </article>
            ))}
            {recoveries.map((option) => (
              <article
                key={option.id}
                className="grid justify-items-start gap-2 rounded-xl border border-line p-4"
              >
                <h3 className="max-w-full font-semibold wrap-anywhere">
                  Gmail · {option.displayName}
                </h3>
                <p className="text-muted">
                  Kontoen er endnu ikke forbundet. Vælg adgang til at læse dine
                  Gmail-beskeder hos Google, og fortsæt.
                </p>
                <button
                  disabled={busy}
                  className={secondary}
                  onClick={() => void connect({ retry: option.id })}
                >
                  Færdiggør forbindelse
                </button>
              </article>
            ))}
          </div>
          <p className="text-muted">
            Brevra får læseadgang til din mail og henter op til 20 af de seneste
            samtaler. Du godkender adgangen hos Google.
          </p>
          <button
            disabled={busy}
            onClick={() => void connect({ provider: "google" })}
            className="rounded-xl bg-primary px-4 py-3 font-semibold text-white disabled:opacity-50"
          >
            Forbind Gmail
          </button>
          <p className="text-muted">
            Brevra henter tekst fra op til 20 af dine seneste private
            en-til-en-samtaler på LinkedIn Classic. Du logger ind hos Unipile.
          </p>
          <button
            disabled={busy}
            onClick={() => void connect({ provider: "linkedin" })}
            className="rounded-xl bg-primary px-4 py-3 font-semibold text-white disabled:opacity-50"
          >
            Forbind LinkedIn
          </button>
        </div>
      </dialog>
    </>
  );
}
