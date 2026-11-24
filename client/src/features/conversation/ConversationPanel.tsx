import type { Conversation } from "../../types/messaging";
import { ConversationHeader } from "./ConversationHeader";
import { MessageHistory } from "./MessageHistory";
import { ReplyComposer } from "./ReplyComposer";

type Props = {
  conversation: Conversation | null;
  draft: string;
  now: string;
  active: boolean;
  onDraftChange: (draft: string) => void;
  onSend: () => void;
  onBack: () => void;
  onShowAssistant: () => void;
};

export function ConversationPanel({
  conversation,
  draft,
  now,
  active,
  onDraftChange,
  onSend,
  onBack,
  onShowAssistant,
}: Props) {
  if (!conversation) {
    return (
      <section
        aria-label="Samtale"
        className="flex h-full flex-col items-center justify-center bg-white p-5 text-center"
      >
        <h1 className="text-[21px] leading-[29px] font-semibold">
          Vælg en samtale
        </h1>
        <p className="mt-2 max-w-xs text-[12px] leading-5 text-muted">
          Vælg en henvendelse i indbakken for at se beskeder og skrive et svar.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-xl bg-mint-soft px-4 py-3 text-[12px] font-semibold text-primary xl:hidden"
        >
          Tilbage til indbakken
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label={`Samtale med ${conversation.sender.name}`}
      className="relative flex h-full min-h-0 flex-col overflow-hidden bg-white"
    >
      <ConversationHeader
        conversation={conversation}
        active={active}
        onBack={onBack}
      />
      <MessageHistory
        key={conversation.id}
        conversation={conversation}
        now={now}
        active={active}
      />
      <ReplyComposer
        draft={draft}
        hasAiDraft={conversation.hasAiDraft}
        onChange={onDraftChange}
        onSend={onSend}
        onShowAssistant={onShowAssistant}
      />
    </section>
  );
}
