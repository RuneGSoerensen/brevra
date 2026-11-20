import { useEffect, useRef } from "react";
import type { Conversation } from "../../types/messaging";
import { MessageBubble } from "./MessageBubble";
import { messageDayKey, messageDayLabel } from "./messageFormatting";

export function MessageHistory({
  conversation,
  now,
  active,
}: {
  conversation: Conversation;
  now: string;
  active: boolean;
}) {
  const history = useRef<HTMLDivElement>(null);
  const messages = [...conversation.messages].sort(
    (a, b) => Date.parse(a.sentAt) - Date.parse(b.sentAt),
  );
  const lastMessageId = messages.at(-1)?.id;

  useEffect(() => {
    if (history.current)
      history.current.scrollTop = history.current.scrollHeight;
  }, [conversation.id, lastMessageId, active]);

  return (
    <div
      ref={history}
      id="conversation-history"
      role="region"
      aria-label="Samtalehistorik"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-workspace px-4 py-[18px] focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2 xl:bg-white xl:p-5"
    >
      <h2 className="mb-[15px] hidden text-[10px] leading-[15px] font-semibold text-muted xl:block">
        SAMTALEHISTORIK
      </h2>
      {messages.length ? (
        <ol aria-label="Beskeder" className="space-y-[11px] xl:space-y-[15px]">
          {messages.map((message, index) => (
            <li key={message.id}>
              {(index === 0 ||
                messageDayKey(messages[index - 1].sentAt) !==
                  messageDayKey(message.sentAt)) && (
                <div className="mb-[11px] flex h-6 justify-center xl:hidden">
                  <span className="flex items-center rounded-[9px] bg-panel px-5 text-[10px] leading-[15px] font-semibold text-muted uppercase">
                    {messageDayLabel(message.sentAt, now)}
                  </span>
                </div>
              )}
              <MessageBubble
                message={message}
                contactName={conversation.sender.name}
                now={now}
              />
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-[13px] border border-dashed border-line bg-panel p-5 text-[12px] leading-5 text-muted">
          Ingen beskeder endnu. Skriv et demosvar for at starte samtalen lokalt.
        </p>
      )}
    </div>
  );
}
