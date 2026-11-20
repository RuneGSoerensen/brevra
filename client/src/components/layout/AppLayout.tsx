import { useReducer, useState } from "react";
import { mockConversations, mockInboxNow } from "../../data/mockConversations";
import { UnifiedInbox } from "../../features/inbox/UnifiedInbox";
import { inboxCounts } from "../../features/inbox/inboxUtils";
import { MobileInboxHeader } from "./MobileInboxHeader";
import { MobileNavigation } from "./MobileNavigation";
import { Sidebar } from "./Sidebar";
import { WorkspacePlaceholder } from "./WorkspacePlaceholder";
import type { WorkspaceView } from "./navigation";
import { ConversationPanel } from "../../features/conversation/ConversationPanel";
import {
  conversationReducer,
  createConversationState,
} from "../../features/conversation/conversationState";

export function AppLayout() {
  const [mobileView, setMobileView] = useState<WorkspaceView>("inbox");
  const [state, dispatch] = useReducer(
    conversationReducer,
    { conversations: mockConversations, now: mockInboxNow },
    createConversationState,
  );
  const selectedConversation =
    state.conversations.find(
      (conversation) => conversation.id === state.selectedConversationId,
    ) ?? null;
  const counts = inboxCounts(state.conversations);

  function selectConversation(conversationId: string) {
    dispatch({ type: "select", conversationId });
    setMobileView("conversation");
  }

  function backToInbox() {
    setMobileView("inbox");
    requestAnimationFrame(() => {
      const selectedCard = document.getElementById(
        `conversation-${state.selectedConversationId}`,
      );
      (
        selectedCard ??
        document.querySelector<HTMLInputElement>('#inbox input[type="search"]')
      )?.focus();
    });
  }

  function updateDraft(text: string) {
    if (selectedConversation)
      dispatch({
        type: "editDraft",
        conversationId: selectedConversation.id,
        text,
      });
  }

  function sendMockReply() {
    if (!selectedConversation) return;
    dispatch({
      type: "sendMock",
      conversationId: selectedConversation.id,
      messageId: crypto.randomUUID(),
      sentAt: new Date(
        Math.max(Date.now(), Date.parse(state.now)),
      ).toISOString(),
    });
  }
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
          {mobileView !== "conversation" && <MobileInboxHeader />}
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
                conversations={state.conversations}
                selectedConversationId={state.selectedConversationId}
                onSelectConversation={selectConversation}
                now={state.now}
              />
            </div>
            <div
              id="conversation-panel"
              className={`${mobileView === "conversation" ? "block" : "hidden"} h-full min-h-0 min-w-0 overflow-hidden border-r border-line xl:block`}
            >
              <ConversationPanel
                conversation={selectedConversation}
                draft={state.drafts[state.selectedConversationId ?? ""] ?? ""}
                now={state.now}
                active={mobileView === "conversation"}
                onDraftChange={updateDraft}
                onSend={sendMockReply}
                onBack={backToInbox}
              />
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
          {mobileView !== "conversation" && (
            <MobileNavigation view={mobileView} onViewChange={setMobileView} />
          )}
        </div>
      </div>
    </>
  );
}
