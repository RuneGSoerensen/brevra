import { useEffect, useRef, useState } from "react";
import type { AiPreferences } from "../../types/ai";
import { ReplyPreferences } from "../assistant/AiCustomization";
import { lengthLabels, toneLabels } from "../assistant/aiDraftUtils";
import { channelLabels } from "../inbox/inboxUtils";
import {
  displaySummary,
  DraftConflict,
  type EditBuffer,
  type InboxApi,
  type ReplySuggestion,
  type Summary,
} from "./api";

type Props = {
  sending: import("./useSending").Sending;
  edits: Map<string, EditBuffer>;
  refresh: number;
  api: InboxApi;
  workspace: string;
  conversation?: Summary;
  active: boolean;
  onBack: () => void;
};

export function LiveAssistant({
  sending,
  api,
  edits,
  refresh,
  workspace,
  conversation,
  active,
  onBack,
}: Props) {
  const [preferences, setPreferences] = useState<AiPreferences>({
    tone: "professional",
    length: "normal",
  });
  const [open, setOpen] = useState(false);
  const id = conversation?.id;
  const key = workspace + ":" + id;
  const [buffer, setBuffer] = useState(() => edits.get(key));
  const [reply, setReply] = useState<ReplySuggestion | null>();
  const [action, setAction] = useState<
    "generate" | "edit" | "approve" | "discard"
  >();
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [retry, setRetry] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const read = useRef<AbortController | null>(null);
  const restoredId = useRef<string | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const loading = !!action || !!sending.busy;
  const changed =
    buffer && (buffer.id !== reply?.id || buffer.version !== reply?.version);
  const dirty = buffer && (changed || buffer.text !== reply?.text);
  function remember(value?: EditBuffer) {
    if (value) edits.set(key, value);
    else edits.delete(key);
    setBuffer(value);
  }
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (active && window.matchMedia("(max-width: 1279px)").matches)
      heading.current?.focus();
  }, [active]);
  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (!id || pending.current) return;
    const controller = new AbortController();
    read.current = controller;
    api
      .draft(workspace, id, controller.signal)
      .then((saved) => {
        if (controller.signal.aborted) return;
        if (saved && saved.conversationId !== id) throw Error();
        setReply(saved);
        if (saved && saved.id !== restoredId.current)
          setPreferences({ tone: saved.tone, length: saved.length });
        restoredId.current = saved?.id;
        setError("");
        setConflict(false);
        setRetry(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError("Kunne ikke hente udkastet.");
          setConflict(true);
        }
      });
    return () => controller.abort();
  }, [api, id, workspace, refresh, reload]);

  async function mutate(kind: NonNullable<typeof action>) {
    if (!id || pending.current || reply === undefined || conflict) return;
    if (kind !== "generate" && !reply) return;
    if (
      kind === "generate" &&
      (dirty || reply?.editedAt || reply?.status === "approved") &&
      !window.confirm("Erstat udkastet og dine ændringer med et nyt forslag?")
    )
      return;
    if (
      kind === "discard" &&
      !window.confirm("Kassér udkastet og eventuelle ændringer?")
    )
      return;
    read.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setAction(kind);
    setError("");
    setRetry(false);
    try {
      const result =
        kind === "generate"
          ? await api.generateReply(
              workspace,
              id,
              {
                ...preferences,
                ...(reply && { draftId: reply.id, version: reply.version }),
              },
              controller.signal,
            )
          : await api.changeDraft(
              workspace,
              id,
              reply!.id,
              kind,
              {
                version: reply!.version,
                ...(kind === "edit" && { text: buffer?.text }),
              },
              controller.signal,
            );
      if (controller.signal.aborted) return;
      if (
        kind !== "discard" &&
        (!result ||
          result.conversationId !== id ||
          !result.text?.trim() ||
          !result.id ||
          !result.version)
      )
        throw Error("Ugyldigt udkast.");
      setReply(result);
      restoredId.current = result?.id;
      remember();
      setOpen(false);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(
        failure instanceof Error
          ? failure.message
          : "Kunne ikke gemme udkastet.",
      );
      setConflict(failure instanceof DraftConflict);
      setRetry(kind === "generate" && !(failure instanceof DraftConflict));
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setAction(undefined);
      }
    }
  }
  const button =
    "min-h-11 rounded-xl border border-line bg-white px-3 text-sm font-semibold disabled:opacity-50";
  return (
    <aside
      aria-label="AI-assistent"
      className={`${active ? "flex" : "hidden"} min-h-0 min-w-0 flex-col border-l border-line bg-panel xl:flex`}
    >
      <header className="shrink-0 bg-deep p-4 text-white xl:bg-panel xl:text-ink">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-11 rounded-lg bg-deep-active px-3 text-sm xl:hidden"
          >
            ‹ Tilbage
          </button>
          <h2 ref={heading} tabIndex={-1} className="text-xl font-semibold">
            AI-assistent
          </h2>
        </div>
        {conversation && (
          <p className="mt-2 truncate text-xs text-sidebar-text xl:text-muted">
            {channelLabels[conversation.channel]} ·{" "}
            {displaySummary(conversation).name}
          </p>
        )}
      </header>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 xl:pt-1">
        {!conversation ? (
          <p className="text-sm text-muted">
            Vælg en samtale for at få et svarforslag.
          </p>
        ) : (
          <>
            {reply === undefined && !error && (
              <p role="status">Henter udkast…</p>
            )}
            {sending.notice && <p role="status">{sending.notice}</p>}
            {reply?.outdated && (
              <p
                role="alert"
                className="rounded-xl bg-warning p-3 text-sm text-warning-text"
              >
                Samtalen er ændret. Forslaget er muligvis forældet. Generer et
                nyt forslag før godkendelse.
              </p>
            )}
            <div aria-live="polite">
              {reply && (
                <article
                  aria-label="AI-forslag til svar"
                  className="rounded-[14px] border border-line bg-white p-4 shadow-card"
                >
                  <h3 className="text-xs font-semibold text-primary">
                    AI-forslag til svar
                  </h3>
                  <p className="mt-1 text-xs text-muted">
                    {toneLabels[reply.tone]} · {lengthLabels[reply.length]}
                  </p>
                  {reply.status === "approved" &&
                    !reply.outdated &&
                    !buffer && (
                      <p className="mt-2 text-sm text-primary">
                        Dit svar er godkendt, men er endnu ikke sendt.
                      </p>
                    )}
                  {(!buffer || changed) && (
                    <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {reply.text}
                    </p>
                  )}
                </article>
              )}
            </div>
            {reply?.status === "available" && !buffer && (
              <p role="status" className="text-sm text-mint-ink">
                Udkastet er gemt.
              </p>
            )}
            {buffer && reply !== undefined && (
              <div className="space-y-2">
                <textarea
                  aria-label="Rediger svar"
                  disabled={loading}
                  maxLength={4000}
                  rows={8}
                  className="w-full rounded-xl border border-line bg-white p-3 text-sm"
                  value={buffer.text}
                  onChange={(event) =>
                    remember({ ...buffer, text: event.target.value })
                  }
                />
                {dirty && (
                  <p className="text-sm text-warning-text">
                    Ændringer ikke gemt
                  </p>
                )}
                {changed && reply !== undefined && (
                  <p className="text-sm">
                    Den gemte version er ændret. Sammenlign teksten før du
                    fortsætter.
                  </p>
                )}
                <div className="grid gap-2">
                  {changed && reply ? (
                    <button
                      className={button}
                      disabled={loading || conflict}
                      onClick={() =>
                        remember({
                          ...buffer,
                          id: reply.id,
                          version: reply.version,
                        })
                      }
                    >
                      Brug min tekst på ny version
                    </button>
                  ) : (
                    <button
                      className={button}
                      disabled={
                        loading ||
                        !dirty ||
                        !buffer.text.trim() ||
                        !!changed ||
                        conflict
                      }
                      onClick={() => mutate("edit")}
                    >
                      Gem ændringer
                    </button>
                  )}
                  <button
                    className={button}
                    disabled={loading}
                    onClick={() => {
                      if (
                        !dirty ||
                        window.confirm("Slet ikke-gemte ændringer?")
                      )
                        remember();
                    }}
                  >
                    Annuller redigering
                  </button>
                </div>
              </div>
            )}
            {reply && !buffer && (
              <div className="grid gap-2">
                <button
                  className={button}
                  disabled={loading || conflict}
                  onClick={() =>
                    remember({
                      id: reply.id,
                      version: reply.version,
                      text: reply.text,
                    })
                  }
                >
                  Rediger svar
                </button>
                {reply.status === "approved" &&
                  conversation.canSend &&
                  !reply.outdated && (
                    <button
                      className={button + " bg-mint-soft text-primary"}
                      disabled={loading || conflict}
                      onClick={() =>
                        sending.submit({
                          draftId: reply.id,
                          version: reply.version,
                          sendRequestId: reply.id,
                        })
                      }
                    >
                      Send godkendt svar
                    </button>
                  )}
                {reply.status === "available" && (
                  <button
                    className={button}
                    disabled={loading || conflict || reply.outdated}
                    onClick={() => mutate("approve")}
                  >
                    Godkend svar
                  </button>
                )}
                <button
                  className={button + " text-danger"}
                  disabled={loading || conflict}
                  onClick={() => mutate("discard")}
                >
                  Kassér udkast
                </button>
              </div>
            )}
            {action && action !== "generate" && (
              <p role="status">Gemmer udkast…</p>
            )}
            {conflict && (
              <button
                className={button}
                onClick={() => setReload((n) => n + 1)}
              >
                Hent seneste version
              </button>
            )}
            <ReplyPreferences
              preferences={preferences}
              pending={
                !!reply &&
                (preferences.tone !== reply.tone ||
                  preferences.length !== reply.length)
              }
              open={open}
              disabled={loading || reply === undefined}
              onToggle={() => setOpen(!open)}
              onChange={setPreferences}
            />
            <p className="text-xs leading-5 text-muted">
              Når du genererer et svar, behandler OpenAI relevante dele af
              samtalen, herunder op til 20 beskeder, emne og kontaktnavn, hvis
              de findes.
            </p>
            {error && (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={loading || conflict || reply === undefined}
              onClick={() => mutate("generate")}
              className="min-h-12 w-full rounded-xl bg-primary px-3 text-sm font-semibold text-white shadow-action disabled:opacity-50"
            >
              {action === "generate"
                ? "Genererer svar…"
                : retry
                  ? "Prøv igen"
                  : reply
                    ? "Generer igen"
                    : "Generer svar"}
            </button>
            <p className="rounded-xl bg-warning p-3 text-xs leading-5 text-warning-text">
              Gennemgå AI-forslaget grundigt. Det kan indeholde fejl.
              Godkendelse sender ingen besked.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
