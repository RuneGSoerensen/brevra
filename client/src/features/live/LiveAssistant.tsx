import { useEffect, useRef, useState } from "react";
import type { AiPreferences } from "../../types/ai";
import { ReplyPreferences } from "../assistant/AiCustomization";
import { lengthLabels, toneLabels } from "../assistant/aiDraftUtils";
import { channelLabels } from "../inbox/inboxUtils";
import {
  displaySummary,
  type InboxApi,
  type ReplySuggestion,
  type Summary,
} from "./api";

type Props = {
  api: InboxApi;
  workspace: string;
  conversation?: Summary;
  active: boolean;
  onBack: () => void;
};

export function LiveAssistant({
  api,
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
  const [loading, setLoading] = useState(false);
  const [reply, setReply] = useState<ReplySuggestion>();
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // The parent keys this panel by workspace and conversation.
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (active && window.matchMedia("(max-width: 1279px)").matches)
      heading.current?.focus();
  }, [active]);

  async function generate() {
    if (!conversation || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError("");
    try {
      const result = await api.generateReply(
        workspace,
        conversation.id,
        preferences,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (
        !result ||
        result.conversationId !== conversation.id ||
        result.tone !== preferences.tone ||
        result.length !== preferences.length ||
        typeof result.text !== "string" ||
        !result.text.trim()
      )
        throw new Error("Serveren returnerede et ugyldigt svar.");
      setReply(result);
      setOpen(false);
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "Kunne ikke generere et svar.",
        );
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setLoading(false);
      }
    }
  }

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
                  <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {reply.text}
                  </p>
                </article>
              )}
            </div>
            <ReplyPreferences
              preferences={preferences}
              pending={
                !!reply &&
                (preferences.tone !== reply.tone ||
                  preferences.length !== reply.length)
              }
              open={open}
              disabled={loading}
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
              disabled={loading}
              onClick={generate}
              className="min-h-12 w-full rounded-xl bg-primary px-3 text-sm font-semibold text-white shadow-action disabled:opacity-50"
            >
              {loading
                ? "Genererer svar…"
                : error
                  ? "Prøv igen"
                  : reply
                    ? "Generer igen"
                    : "Generer svar"}
            </button>
            <p className="rounded-xl bg-warning p-3 text-xs leading-5 text-warning-text">
              Gennemgå AI-forslaget grundigt. Det kan indeholde fejl. Ingen
              besked sendes.
            </p>
          </>
        )}
      </div>
    </aside>
  );
}
