import { useEffect, useRef } from "react";
import type { AiDraft, AiDraftCommand } from "../../types/ai";

export function AiDraftCard({
  draft,
  onCommand,
}: {
  draft: AiDraft;
  onCommand: (command: AiDraftCommand) => void;
}) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const editing = draft.status === "editing";
  useEffect(() => {
    if (editing) editor.current?.focus();
  }, [editing, draft.id]);

  return (
    <article
      id="ai-reply-card"
      aria-label="AI-forslag til svar"
      className="flex min-h-[clamp(0px,calc(100dvh-544px),300px)] max-h-[300px] shrink-0 flex-col gap-[13px] overflow-y-auto overscroll-contain rounded-[15px] border border-line bg-white p-[17px] shadow-card xl:min-h-[clamp(0px,calc(100dvh-520px),420px)] xl:max-h-[420px] xl:gap-3 xl:rounded-[14px] xl:p-4"
    >
      <div className="flex items-center justify-between gap-2 text-[10px] leading-[15px] font-semibold text-muted xl:text-[11px] xl:leading-4">
        <h2>AI-FORSLAG TIL SVAR</h2>
        <span className="font-normal">Mock</span>
      </div>
      {editing ? (
        <>
          <label htmlFor="ai-reply-editor" className="sr-only">
            Redigér AI-forslag
          </label>
          <textarea
            ref={editor}
            id="ai-reply-editor"
            value={draft.editingText}
            onChange={(event) =>
              onCommand({ type: "aiEditChange", text: event.target.value })
            }
            rows={9}
            className="min-h-[190px] w-full flex-1 resize-y rounded-lg border border-line bg-white p-2 text-[14px] leading-[22px] [overflow-wrap:anywhere]"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onCommand({ type: "aiEditSave" })}
              disabled={!draft.editingText.trim()}
              className="min-h-10 flex-1 rounded-lg bg-primary px-3 py-2 text-[12px] font-semibold text-white disabled:opacity-40"
            >
              Gem ændringer
            </button>
            <button
              type="button"
              onClick={() => onCommand({ type: "aiEditCancel" })}
              className="min-h-10 rounded-lg border border-line px-3 py-2 text-[12px] font-semibold"
            >
              Annullér
            </button>
          </div>
          <p className="text-[11px] leading-4 text-muted">
            Gem dine ændringer før du godkender.
          </p>
        </>
      ) : (
        <p className="whitespace-pre-wrap text-[14px] leading-[22px] [overflow-wrap:anywhere]">
          {draft.text}
        </p>
      )}
      {draft.origin !== "mock" && !editing && (
        <p
          role="status"
          className="mt-auto pt-3 text-[10px] leading-[15px] text-muted"
        >
          {draft.origin === "customized"
            ? "Lokal skabelon anvendt · Ingen AI-generering"
            : "Dine ændringer er gemt lokalt"}
        </p>
      )}
    </article>
  );
}
