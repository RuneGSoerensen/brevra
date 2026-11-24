import type { Message } from "../../types/messaging";
import { messageDayLabel, messageTime } from "./messageFormatting";

export function MessageBubble({
  message,
  contactName,
  now,
}: {
  message: Message;
  contactName: string;
  now: string;
}) {
  const outgoing = message.direction === "outgoing";
  return (
    <article
      aria-label={outgoing ? "Besked fra dig" : `Besked fra ${contactName}`}
      className={`rounded-[13px] px-[14px] py-3 xl:rounded-[15px] xl:p-[13px] xl:shadow-card ${outgoing ? "ml-auto min-h-[105px] w-[86%] bg-mint-soft xl:min-h-[101px]" : "min-h-[122px] w-[92%] border border-line bg-white xl:min-h-[118px] xl:w-[94%] xl:border-transparent xl:bg-panel"}`}
    >
      <p
        className={`text-[11px] leading-4 font-semibold xl:text-ink ${outgoing ? "text-mint-ink" : "text-muted"}`}
      >
        {outgoing ? "Du" : contactName.split(" ")[0]} ·{" "}
        <time
          dateTime={message.sentAt}
          title={new Date(message.sentAt).toLocaleString("da-DK", {
            timeZone: "Europe/Copenhagen",
          })}
        >
          <span className="hidden xl:inline">
            {messageDayLabel(message.sentAt, now).toLocaleLowerCase(
              "da-DK",
            )}{" "}
          </span>
          {messageTime(message.sentAt)}
        </time>
      </p>
      <p className="mt-[9px] whitespace-pre-wrap text-[13px] leading-[19px] [overflow-wrap:anywhere] xl:mt-2 xl:leading-5">
        {message.body}
      </p>
      {message.delivery === "mock" && (
        <p className="mt-2 text-[10px] leading-[15px] font-semibold text-mint-ink">
          {message.aiDraftId ? "Godkendt AI-forslag · " : ""}
          Kun lokalt · Ikke sendt til platformen
        </p>
      )}
    </article>
  );
}
