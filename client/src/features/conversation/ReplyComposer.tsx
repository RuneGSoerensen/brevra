import { DesignIcon } from "../../components/ui/DesignIcon";

type Props = {
  disabled?: boolean;
  draft: string;
  hasAiDraft: boolean;
  onChange: (draft: string) => void;
  onSend: () => void;
  onShowAssistant: () => void;
};

export function ReplyComposer({
  disabled,
  draft,
  hasAiDraft,
  onChange,
  onSend,
  onShowAssistant,
}: Props) {
  return (
    <form
      aria-label="Manuelt svar"
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
      }}
      className="shrink-0 border-t border-line bg-white px-5 pt-[13px] pb-[max(12px,env(safe-area-inset-bottom))] xl:bg-panel xl:p-[17px]"
    >
      {hasAiDraft && (
        <button
          type="button"
          onClick={onShowAssistant}
          title="Ai-svar"
          className="mb-2 flex h-12 w-full items-center justify-center rounded-[12px] bg-primary text-[14px] leading-5 font-semibold text-white xl:hidden"
        >
          Gennemse AI-forslag
        </button>
      )}

      <div className="flex gap-2 rounded-[12px] border border-line bg-panel p-[11px] shadow-card focus-within:ring-2 focus-within:ring-primary xl:bg-white">
        <textarea
          id="manual-reply"
          disabled={disabled}
          maxLength={4000}
          value={draft}
          onChange={(event) => onChange(event.target.value)}
          rows={2}
          aria-label="Skriv et svar"
          placeholder="Skriv en besked ..."
          className="min-h-[44px] min-w-0 flex-1 resize-none bg-transparent text-base xl:text-[12px] leading-[20px] text-ink outline-none placeholder:text-muted focus-visible:outline-none"
        />
        <button
          type="submit"
          disabled={disabled || !draft.trim()}
          aria-label="Send svar"
          title="Send beskeden"
          className="flex size-11 shrink-0 items-start justify-center self-end rounded-lg disabled:opacity-50"
        >
          <DesignIcon name="send" />
        </button>
      </div>
    </form>
  );
}
