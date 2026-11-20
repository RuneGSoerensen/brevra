import { useEffect, useRef } from "react";
import type { Conversation } from "../../types/messaging";
import { DesignIcon } from "../../components/ui/DesignIcon";
import { channelLabels } from "../inbox/inboxUtils";

type Props = {
  conversation: Conversation;
  active: boolean;
  onBack: () => void;
};

export function ConversationHeader({ conversation, active, onBack }: Props) {
  const mobileTitle = useRef<HTMLHeadingElement>(null);
  const status = conversation.needsReply
    ? "Kræver svar"
    : conversation.status === "concept"
      ? "Koncept"
      : "Behandlet";
  const platform = channelLabels[conversation.channel];
  const initials = conversation.sender.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("");

  useEffect(() => {
    if (active && window.matchMedia("(max-width: 1279px)").matches)
      mobileTitle.current?.focus();
  }, [conversation.id, active]);

  return (
    <header className="shrink-0 border-b border-line bg-white">
      <div className="flex min-h-[88px] items-center gap-3 border-b border-line px-[18px] xl:hidden">
        <button
          type="button"
          onClick={onBack}
          aria-label="Tilbage til indbakken"
          className="flex size-10 shrink-0 items-center justify-center rounded-[12px] border border-line bg-deep-active"
        >
          <span className="rotate-180">
            <DesignIcon name="chevron" />
          </span>
        </button>
        <div className="min-w-0 flex-1 py-4">
          <h1
            ref={mobileTitle}
            tabIndex={-1}
            className="truncate text-[17px] leading-[25px] font-semibold"
          >
            {conversation.sender.name}
          </h1>
          <p className="mt-1 text-[11px] leading-4 text-mint-ink">
            {platform} · {status}
          </p>
        </div>
        <span
          aria-hidden="true"
          className="flex size-[42px] shrink-0 items-center justify-center rounded-full bg-mint-soft text-[12px] font-semibold text-mint-ink"
        >
          {initials}
        </span>
      </div>
      <div className="hidden min-h-[125px] flex-col gap-[7px] p-5 xl:flex">
        <div className="flex min-h-[33px] flex-wrap items-start gap-3">
          <h1 className="min-w-0 text-[21px] leading-[29px] font-semibold [overflow-wrap:anywhere]">
            {conversation.sender.name}
          </h1>
          <span className="rounded-lg bg-mint-soft px-4 py-[5px] text-[11px] leading-[15px] font-semibold text-mint-ink">
            {platform}
          </span>
        </div>
        <p className="text-[12px] leading-[17px] text-muted [overflow-wrap:anywhere]">
          {conversation.subject}
        </p>
        <p className="text-[11px] leading-4 font-semibold text-mint-ink">
          {status}
          {conversation.hasAiDraft ? " · AI-forslag klar" : ""}
        </p>
      </div>
      <div className="min-h-[82px] px-5 pt-[13px] pb-3 xl:hidden">
        <h2 className="text-[17px] leading-[25px] font-semibold [overflow-wrap:anywhere]">
          {conversation.subject}
        </h2>
        <p className="mt-[5px] text-[12px] leading-[17px] text-muted">
          {conversation.hasAiDraft ? "AI-forslag klar" : status}
        </p>
      </div>
    </header>
  );
}
