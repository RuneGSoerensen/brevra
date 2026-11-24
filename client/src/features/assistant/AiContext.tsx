import type { AiDraft, AiDraftCommand, MockAiSuggestion } from "../../types/ai";
import type { Conversation } from "../../types/messaging";
import { latestMessage } from "../inbox/inboxUtils";

export function AiContext({
  draft,
  suggestion,
  conversation,
  onCommand,
}: {
  draft: AiDraft;
  suggestion: MockAiSuggestion;
  conversation: Conversation;
  onCommand: (command: AiDraftCommand) => void;
}) {
  const latest = latestMessage(conversation);
  return (
    <div className="shrink-0 rounded-[13px] border border-line bg-white shadow-card xl:rounded-[12px]">
      <div className="flex min-h-[53px] items-center justify-between gap-3 px-[15px] py-[6px] xl:min-h-[56px] xl:py-[10px]">
        <div className="min-w-0">
          <p
            id="ai-context-label"
            className="text-[13px] leading-[19px] font-semibold"
          >
            Vis AI-kontekst
          </p>
          <p className="mt-[3px] text-[11px] leading-4 text-muted">
            {draft.showContext
              ? "Datagrundlag for mock-forslaget"
              : "Detaljer skjult som standard"}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={draft.showContext}
          aria-labelledby="ai-context-label"
          aria-controls="ai-context-details"
          onClick={() => onCommand({ type: "aiToggleContext" })}
          className={`relative h-6 w-[42px] shrink-0 rounded-full ${draft.showContext ? "border border-primary bg-primary" : ""}`}
        >
          {draft.showContext ? (
            <span className="absolute top-[2px] right-[2px] size-[18px] rounded-full bg-white shadow-sm" />
          ) : (
            <img
              src="/assets/figma/AiContextSwitchOff.svg"
              alt=""
              aria-hidden="true"
              className="absolute top-0 left-0 block max-w-none"
            />
          )}
        </button>
      </div>
      {draft.showContext && (
        <div
          id="ai-context-details"
          className="space-y-2 border-t border-line p-3 text-[11px] leading-[17px] text-muted"
        >
          <p className="font-semibold text-ink">
            Fiktiv samtalehistorik · Lokalt eksempel
          </p>
          <ul className="list-disc space-y-1 pl-4">
            {suggestion.context.map((context) => (
              <li key={context}>{context}</li>
            ))}
          </ul>
          {latest && (
            <p className="[overflow-wrap:anywhere]">
              <span className="font-semibold">Seneste besked: </span>
              {latest.body}
            </p>
          )}
          <p>Ingen eksterne kilder er hentet. Ingen modelkald er foretaget.</p>
        </div>
      )}
    </div>
  );
}
