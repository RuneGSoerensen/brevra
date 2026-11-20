import type { Conversation } from "../../types/messaging";
import { DesignIcon } from "../../components/ui/DesignIcon";
import {
  channelLabels,
  conversationStatus,
  formatTimestamp,
  latestMessage,
} from "./inboxUtils";

type Props = {
  conversation: Conversation;
  selected: boolean;
  now: string;
  onSelect: (id: string) => void;
};

export function ConversationCard({
  conversation,
  selected,
  now,
  onSelect,
}: Props) {
  const message = latestMessage(conversation);
  const statusColor = conversation.hasAiDraft
    ? selected
      ? "text-mint-ink"
      : "text-muted"
    : conversation.needsReply
      ? "text-danger"
      : "text-muted";
  const mobileTextIcon =
    conversation.channel === "linkedin"
      ? "in"
      : conversation.channel === "instagram"
        ? "IG"
        : null;

  return (
    <button
      id={`conversation-${conversation.id}`}
      type="button"
      onClick={() => onSelect(conversation.id)}
      aria-pressed={selected}
      aria-controls="conversation-panel"
      className={`relative flex min-h-[78px] w-full items-center gap-[10px] rounded-[12px] border px-[10px] py-[5px] text-left transition-colors xl:min-h-[98px] xl:items-start xl:gap-[9px] xl:rounded-[13px] xl:p-[11px] ${selected ? "border-selected-border bg-selected shadow-selected" : "border-line bg-white hover:bg-panel"}`}
    >
      <span className="flex size-[36px] shrink-0 items-center justify-center rounded-[10px] border border-line bg-white xl:size-[31px] xl:rounded-[9px]">
        <span className="xl:hidden">
          {mobileTextIcon ? (
            <span
              aria-hidden="true"
              className="text-[15px] leading-[22px] font-semibold"
            >
              {mobileTextIcon}
            </span>
          ) : (
            <DesignIcon name={conversation.channel} size={23} />
          )}
        </span>
        <span className="hidden xl:inline-flex">
          <DesignIcon
            name={conversation.channel}
            size={
              conversation.channel === "linkedin" ||
              conversation.channel === "instagram"
                ? 20
                : 22
            }
          />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-[4px] xl:gap-[6px]">
        <span className="flex min-h-[18px] items-center justify-between gap-2 xl:min-h-[20px] xl:justify-start">
          <span className="truncate text-[13px] leading-[19px] font-semibold xl:w-[176px]">
            {conversation.sender.name}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[10px] leading-[15px] text-muted">
            {conversation.isUnread && (
              <span
                aria-hidden="true"
                className="size-[5px] rounded-full bg-primary"
              />
            )}
            <span className="sr-only">
              {conversation.isUnread ? "Ulæst" : "Læst"}.{" "}
            </span>
            {message && (
              <time
                dateTime={message.sentAt}
                title={new Date(message.sentAt).toLocaleString("da-DK", {
                  timeZone: "Europe/Copenhagen",
                })}
              >
                {formatTimestamp(message.sentAt, now)}
              </time>
            )}
          </span>
        </span>
        <span
          className={`truncate text-[10px] leading-[15px] font-semibold ${statusColor}`}
        >
          <span className="uppercase">
            {channelLabels[conversation.channel]}
          </span>{" "}
          · {conversationStatus(conversation)}
        </span>
        <span className="truncate text-[11px] leading-4 text-muted">
          {message?.delivery === "mock" ? "Du (demo): " : ""}
          {message?.body ?? "Ingen beskeder endnu"}
        </span>
      </span>
    </button>
  );
}
