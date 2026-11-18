import { useState } from "react";
import { mockConversations, mockInboxNow } from "../../data/mockConversations";
import { UnifiedInbox } from "../../features/inbox/UnifiedInbox";
import { inboxCounts } from "../../features/inbox/inboxUtils";
import { MobileInboxHeader } from "./MobileInboxHeader";
import { MobileNavigation } from "./MobileNavigation";
import { Sidebar } from "./Sidebar";
import { WorkspacePlaceholder } from "./WorkspacePlaceholder";
import type { WorkspaceView } from "./navigation";

export function AppLayout() {
  const [mobileView, setMobileView] = useState<WorkspaceView>("inbox");
  // Saves the conversation that is currently selected, so it remains selected when filtering
  // the inbox or changing the view on the mobile device. Used later for the conversation panel.
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(mockConversations[0]?.id ?? null);
  const counts = inboxCounts(mockConversations);
  return (
    <>
      <a
        href="#workspace"
        className="sr-only fixed top-3 left-3 z-50 rounded-lg bg-white p-3 text-primary focus:not-sr-only"
      >
        Gå til indhold
      </a>
      <div className="h-dvh overflow-hidden xl:grid xl:grid-cols-[190px_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]">
        <Sidebar counts={counts} />
        <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
          <MobileInboxHeader />
          <main
            id="workspace"
            tabIndex={-1}
            className="min-h-0 flex-1 overflow-hidden xl:grid xl:grid-cols-[336px_minmax(0,1fr)_400px] xl:grid-rows-[minmax(0,1fr)]"
          >
            <div
              id="inbox"
              className={`${mobileView === "inbox" ? "block" : "hidden"} h-full min-h-0 min-w-0 overflow-hidden border-line xl:block xl:border-r`}
            >
              <UnifiedInbox
                conversations={mockConversations}
                selectedConversationId={selectedConversationId}
                onSelectConversation={setSelectedConversationId}
                now={mockInboxNow}
              />
            </div>
            <div
              className={`${mobileView === "conversation" ? "block" : "hidden"} h-full min-h-0 min-w-0 overflow-y-auto border-r border-line xl:block`}
            >
              <WorkspacePlaceholder
                title="Samtale"
                description="Beskeder og svar samlet ét sted."
              >
                Her kommer samtalehistorikken og feltet til at skrive et svar.
              </WorkspacePlaceholder>
            </div>
            <div
              className={`${mobileView === "assistant" ? "block" : "hidden"} h-full min-h-0 min-w-0 overflow-y-auto xl:block`}
            >
              <WorkspacePlaceholder
                title="Svarassistent"
                description="AI hjælper dig med at forberede et svar."
                assistant
              >
                Her kommer dit AI-forslag til svar.
                <p className="mt-3">
                  AI sender ikke beskeder uden din godkendelse.
                </p>
              </WorkspacePlaceholder>
            </div>
          </main>
          <MobileNavigation view={mobileView} onViewChange={setMobileView} />
        </div>
      </div>
    </>
  );
}
