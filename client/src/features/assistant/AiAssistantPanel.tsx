import { useEffect, useRef } from "react";
import type { AiDraft, AiDraftCommand, MockAiSuggestion } from "../../types/ai";
import type { Conversation } from "../../types/messaging";
import { DesignIcon } from "../../components/ui/DesignIcon";
import { channelLabels, latestMessage } from "../inbox/inboxUtils";
import { aiStatusLabel, isAiDraftPending } from "./aiDraftUtils";
import { AiDraftCard } from "./AiDraftCard";
import { AiCustomization } from "./AiCustomization";
import { AiContext } from "./AiContext";

type Props = {
  conversation: Conversation | null;
  draft: AiDraft | null;
  suggestion: MockAiSuggestion | null;
  active: boolean;
  onCommand: (command: AiDraftCommand) => void;
  onApprove: () => void;
  onBack: () => void;
};

export function AiAssistantPanel({
  conversation,
  draft,
  suggestion,
  active,
  onCommand,
  onApprove,
  onBack,
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (active && window.matchMedia("(max-width: 1279px)").matches)
      heading.current?.focus();
  }, [active, conversation?.id]);
  const platform = conversation ? channelLabels[conversation.channel] : "";
  const pending = isAiDraftPending(draft ?? undefined);
  const stale =
    conversation &&
    pending &&
    (latestMessage(conversation)?.id ?? null) !== draft?.basedOnMessageId;

  return (
    <section
      aria-label="Svarassistent"
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-workspace xl:bg-panel"
    >
      <header className="min-h-[96px] shrink-0 bg-deep px-[18px] pt-[18px] pb-[18px] text-white xl:min-h-0 xl:bg-panel xl:pb-[10px] xl:text-ink">
        <div className="flex h-9 items-center gap-3 xl:h-[29px]">
          <button
            type="button"
            onClick={onBack}
            aria-label="Tilbage fra svarassistenten"
            className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-deep-active focus-visible:outline-mint-bright xl:hidden"
          >
            <span className="rotate-180">
              <DesignIcon name="chevron" size={18} />
            </span>
          </button>
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-[20px] leading-[29px] font-semibold xl:text-[21px]"
          >
            Svarassistent
          </h1>
        </div>
        <p className="mt-[7px] truncate text-[11px] leading-4 text-sidebar-text xl:mt-[10px] xl:text-muted">
          {conversation
            ? `Til: ${conversation.sender.name} · Via: ${platform}`
            : "Vælg en samtale for at se et svarforslag"}
        </p>
      </header>
      <div
        id="ai-assistant-content"
        className="flex min-h-0 flex-1 flex-col gap-[10px] overflow-y-auto overscroll-contain px-4 pt-[17px] pb-[max(16px,env(safe-area-inset-bottom))] xl:px-[18px] xl:pt-0 xl:pb-[18px]"
      >
        {!conversation || !draft || !suggestion ? (
          <div className="rounded-[14px] border border-line bg-white p-5 text-[12px] leading-5 text-muted">
            <h2 className="font-semibold text-ink">
              {!conversation
                ? "Ingen samtale valgt"
                : "Intet AI-forslag tilgængeligt"}
            </h2>
            <p className="mt-2">
              {!conversation
                ? "Vælg en samtale i indbakken for at se dens svarforslag."
                : "Der er ikke oprettet et mock-forslag til denne samtale. Du kan stadig skrive et manuelt svar."}
            </p>
          </div>
        ) : (
          <>
            <p
              role="status"
              className="flex min-h-[31px] max-w-full shrink-0 items-center justify-center rounded-[9px] bg-mint-soft px-2 py-1 text-center text-[11px] leading-4 font-semibold text-mint-ink xl:min-h-[25px] xl:w-[293px] xl:px-4"
            >
              {aiStatusLabel(draft)}
            </p>
            {draft.status === "ignored" ? (
              <div className="rounded-[14px] border border-line bg-white p-5 text-[12px] leading-5 text-muted">
                <h2 className="font-semibold text-ink">
                  Forslaget er ignoreret
                </h2>
                <p className="mt-2">
                  Ingen besked er sendt. Du kan fortsætte med et manuelt svar i
                  samtalen.
                </p>
              </div>
            ) : (
              <AiDraftCard draft={draft} onCommand={onCommand} />
            )}
            {pending && <AiCustomization draft={draft} onCommand={onCommand} />}
            <AiContext
              draft={draft}
              suggestion={suggestion}
              conversation={conversation}
              onCommand={onCommand}
            />
            {pending && (
              <>
                <div className="min-h-[70px] shrink-0 rounded-[12px] bg-warning px-[13px] py-[10px] text-warning-text xl:min-h-[66px] xl:p-[11px]">
                  <h2 className="text-[12px] leading-[17px] font-semibold">
                    ! Tjek før afsendelse
                  </h2>
                  <p className="mt-[6px] text-[11px] leading-4">
                    {suggestion.review}
                  </p>
                  {stale && (
                    <p className="mt-2 text-[11px] leading-4">
                      Samtalen er ændret siden dette mock-forslag. Gennemgå
                      indholdet igen.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onApprove}
                  disabled={draft.status !== "available" || !draft.text.trim()}
                  className="flex min-h-[47px] shrink-0 flex-col items-center justify-center rounded-[12px] bg-primary px-[9px] py-1 text-white shadow-action disabled:opacity-40 xl:min-h-[44px]"
                >
                  <span className="text-[14px] leading-5 font-semibold xl:text-[13px] xl:leading-[19px]">
                    Godkend og send
                  </span>
                  <span className="text-[10px] leading-[13px]">
                    Kun i lokal prototype
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onCommand({ type: "aiEditStart" })}
                  disabled={draft.status === "editing"}
                  className="min-h-[45px] shrink-0 rounded-[12px] border border-line bg-white p-[9px] text-[14px] leading-5 font-semibold shadow-card disabled:opacity-40 xl:min-h-[42px] xl:text-[13px] xl:leading-[19px]"
                >
                  Redigér svar
                </button>
                <button
                  type="button"
                  onClick={() => onCommand({ type: "aiIgnore" })}
                  disabled={draft.status === "editing"}
                  className="min-h-6 shrink-0 rounded text-center text-[12px] leading-[17px] font-semibold text-danger disabled:opacity-40 xl:min-h-[26px] xl:px-[3px] xl:text-left xl:text-[11px] xl:leading-4"
                >
                  Ignorér AI-forslaget
                </button>
              </>
            )}
            {draft.status === "approved" && (
              <p className="rounded-[12px] border border-line bg-white p-3 text-[12px] leading-5 text-mint-ink">
                Svaret er tilføjet samtalen i den lokale prototype. Ingen besked
                er sendt til {platform}.
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
