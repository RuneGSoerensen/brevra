import type { Conversation, Message } from "../../types/messaging";

export type ConversationState = {
  conversations: readonly Conversation[];
  selectedConversationId: string | null;
  drafts: Record<string, string>;
  now: string;
};

type ConversationAction =
  | { type: "select"; conversationId: string | null }
  | { type: "editDraft"; conversationId: string; text: string }
  | {
      type: "sendMock";
      conversationId: string;
      messageId: string;
      sentAt: string;
    };

export function createConversationState({
  conversations,
  now,
}: {
  conversations: readonly Conversation[];
  now: string;
}): ConversationState {
  return {
    conversations,
    selectedConversationId: conversations[0]?.id ?? null,
    drafts: {},
    now,
  };
}

export function conversationReducer(
  state: ConversationState,
  action: ConversationAction,
): ConversationState {
  if (action.type === "select" && action.conversationId === null) {
    return { ...state, selectedConversationId: null };
  }
  const conversation = state.conversations.find(
    (item) => item.id === action.conversationId,
  );
  if (!conversation) return state;

  switch (action.type) {
    case "select":
      return {
        ...state,
        selectedConversationId: conversation.id,
        conversations: state.conversations.map((item) =>
          item.id === conversation.id ? { ...item, isUnread: false } : item,
        ),
      };
    case "editDraft":
      return {
        ...state,
        drafts: { ...state.drafts, [conversation.id]: action.text },
      };
    case "sendMock": {
      const body = state.drafts[conversation.id]?.trim();
      if (
        !body ||
        !Number.isFinite(Date.parse(action.sentAt)) ||
        conversation.messages.some((message) => message.id === action.messageId)
      )
        return state;
      const message: Message = {
        id: action.messageId,
        conversationId: conversation.id,
        direction: "outgoing",
        body,
        sentAt: action.sentAt,
        delivery: "mock",
      };
      // No external send took place, so reply/draft/status flags stay unchanged.
      return {
        ...state,
        conversations: state.conversations.map((item) =>
          item.id === conversation.id
            ? { ...item, messages: [...item.messages, message] }
            : item,
        ),
        drafts: { ...state.drafts, [conversation.id]: "" },
        now: action.sentAt,
      };
    }
  }
}
