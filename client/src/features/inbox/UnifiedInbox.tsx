import { useState } from "react";
import type { Conversation } from "../../types/messaging";
import { DesignIcon } from "../../components/ui/DesignIcon";
import { ConversationCard } from "./ConversationCard";
import { InboxFilters } from "./InboxFilters";
import { filterConversations, inboxCounts } from "./inboxUtils";
import type { InboxFilter } from "./inboxUtils";

import { channels, navigationItems, type InboxScope } from "../../components/layout/navigation";

type Props = {
  scope: InboxScope;
  filter: InboxFilter;
  onFilterChange: (filter: InboxFilter) => void;
  onResetScope: () => void;
  conversations: readonly Conversation[];
  selectedConversationId: string | null;
  onSelectConversation: (id: string) => void;
  now: string;
};

export function UnifiedInbox({
  conversations,
  scope, filter, onFilterChange, onResetScope,
  selectedConversationId,
  onSelectConversation,
  now,
}: Props) {
  const [query, setQuery] = useState("");
  const visibleConversations = filterConversations(
    conversations,
    query,
    filter,
    scope,
  );
  const counts = inboxCounts(conversations);

  return (
    <section
      aria-labelledby="inbox-title"
      className="relative flex flex-1 min-h-0 flex-col bg-white"
    >
      <header className="shrink-0 px-5 pt-[17px] xl:min-h-[188px] xl:border-b xl:border-line xl:px-[15px] xl:pt-[15px]">
        <h1
          id="inbox-title"
          className="text-[25px] leading-8 font-semibold xl:text-[24px] xl:leading-[31px]"
        >
          Smart indbakke
        </h1>
        <p className="mt-[3px] text-[12px] leading-[17px] text-muted xl:mt-[10px] xl:text-[11px] xl:leading-4">
          {counts.needsReply} kræver handling · {counts.drafts} udkast klar
        </p>
        <label className="mt-4 flex h-[44px] items-center gap-[10px] rounded-[12px] border border-line bg-panel px-[13px] focus-within:ring-2 focus-within:ring-primary xl:mt-[10px] xl:h-[38px] xl:gap-[9px] xl:rounded-[11px] xl:px-[10px]">
          <span className="xl:hidden">
            <DesignIcon name="search" size={20} />
          </span>
          <span className="hidden xl:inline-flex">
            <DesignIcon name="search" />
          </span>
          <span className="sr-only">Søg i alle kanaler</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Søg i alle kanaler"
            aria-controls="inbox-results"
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] leading-[19px] text-ink outline-none placeholder:text-muted focus-visible:outline-none xl:text-[12px] xl:leading-[17px]"
          />
        </label>
        {scope !== "inbox" && (
          <button type="button" onClick={onResetScope} className="mt-2 rounded-lg bg-mint-soft px-3 py-1 text-xs text-primary">
            {[...navigationItems, ...channels].find(item => item.id === scope)?.label} &middot; Fjern filter
          </button>
        )}
        <InboxFilters value={filter} onChange={onFilterChange} />
        <h2 className="mt-4 text-[10px] leading-[15px] font-semibold text-muted xl:mt-[10px]">
          SENESTE HENVENDELSER
        </h2>
      </header>
      <p role="status" className="sr-only">
        {visibleConversations.length}{" "}
        {visibleConversations.length === 1 ? "samtale" : "samtaler"} fundet.
      </p>
      <div
        id="inbox-results"
        className="min-h-0 flex-1 overflow-y-auto px-5 pt-[9px] pb-5 xl:p-[10px]"
      >
        {visibleConversations.length ? (
          <ul
            aria-label="Samtaler"
            className="flex flex-col gap-[7px] xl:gap-[9px]"
          >
            {visibleConversations.map((conversation) => (
              <li key={conversation.id}>
                <ConversationCard
                  conversation={conversation}
                  selected={conversation.id === selectedConversationId}
                  onSelect={onSelectConversation}
                  now={now}
                />
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-[13px] border border-line bg-panel p-5 text-[12px] leading-5 text-muted">
            <h3 className="font-semibold text-ink">Ingen samtaler fundet</h3>
            <p className="mt-1">
              Prøv en anden søgning eller vælg et andet filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                onResetScope();
                onFilterChange("all");
              }}
              className="mt-3 rounded-lg bg-mint-soft px-3 py-2 font-semibold text-primary"
            >
              Vis alle samtaler
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
