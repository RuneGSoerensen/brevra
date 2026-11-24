import type { Conversation, Message } from "../../types/messaging";
import type { AiDraft, AiDraftCommand, MockAiSuggestion } from "../../types/ai";
import {
  createAiDraft,
  formatMockSuggestion,
  isAiDraftPending,
} from "../assistant/aiDraftUtils";

export type ConversationState = {
  conversations: readonly Conversation[];
  selectedConversationId: string | null;
  drafts: Record<string, string>;
  now: string;
  aiDrafts: Record<string, AiDraft>;
  aiSuggestions: Readonly<Record<string, MockAiSuggestion>>;
};

export type AiAction = { conversationId: string; draftId: string } & (
  | AiDraftCommand
  | { type: "aiApprove"; messageId: string; sentAt: string }
);

type ConversationAction =
  | { type: "select"; conversationId: string | null }
  | { type: "editDraft"; conversationId: string; text: string }
  | {
      type: "sendMock";
      conversationId: string;
      messageId: string;
      sentAt: string;
    }
  | AiAction;

export function createConversationState({
  conversations,
  now,
  aiSuggestions = {},
}: {
  conversations: readonly Conversation[];
  now: string;
  aiSuggestions?: Readonly<Record<string, MockAiSuggestion>>;
}): ConversationState {
  const aiDrafts: Record<string, AiDraft> = {};
  for (const conversation of conversations) {
    const suggestion = aiSuggestions[conversation.id];
    if (suggestion && suggestion.conversationId === conversation.id)
      aiDrafts[conversation.id] = createAiDraft(suggestion, conversation);
  }
  return {
    conversations: conversations.map((conversation) => ({
      ...conversation,
      hasAiDraft: isAiDraftPending(aiDrafts[conversation.id]),
    })),
    selectedConversationId: conversations[0]?.id ?? null,
    drafts: {},
    now,
    aiDrafts,
    aiSuggestions,
  };
}

function updateAiDraft(
  state: ConversationState,
  draft: AiDraft,
): ConversationState {
  return {
    ...state,
    aiDrafts: { ...state.aiDrafts, [draft.conversationId]: draft },
    // Existing Inbox and Conversation components consume this derived flag.
    conversations: state.conversations.map((conversation) =>
      conversation.id === draft.conversationId
        ? { ...conversation, hasAiDraft: isAiDraftPending(draft) }
        : conversation,
    ),
  };
}

function appendMockMessage(
  state: ConversationState,
  conversation: Conversation,
  body: string,
  messageId: string,
  sentAt: string,
  aiDraftId?: string,
): ConversationState {
  if (
    !body.trim() ||
    !Number.isFinite(Date.parse(sentAt)) ||
    state.conversations.some((item) =>
      item.messages.some((message) => message.id === messageId),
    )
  )
    return state;
  const message: Message = {
    id: messageId,
    conversationId: conversation.id,
    direction: "outgoing",
    body: body.trim(),
    sentAt,
    delivery: "mock",
    ...(aiDraftId ? { aiDraftId } : {}),
  };
  return {
    ...state,
    conversations: state.conversations.map((item) =>
      item.id === conversation.id
        ? { ...item, messages: [...item.messages, message] }
        : item,
    ),
    now: Date.parse(sentAt) > Date.parse(state.now) ? sentAt : state.now,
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
  const aiDraft = state.aiDrafts[conversation.id];
  if ("draftId" in action && (!aiDraft || aiDraft.id !== action.draftId))
    return state;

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
      if (!body) return state;
      const next = appendMockMessage(
        state,
        conversation,
        body,
        action.messageId,
        action.sentAt,
      );
      if (next === state) return state;
      return {
        ...next,
        drafts: { ...state.drafts, [conversation.id]: "" },
      };
    }
    case "aiEditStart":
      if (aiDraft?.status !== "available") return state;
      return updateAiDraft(state, {
        ...aiDraft,
        status: "editing",
        editingText: aiDraft.text,
      });
    case "aiEditChange":
      if (aiDraft?.status !== "editing") return state;
      return updateAiDraft(state, { ...aiDraft, editingText: action.text });
    case "aiEditSave":
      if (aiDraft?.status !== "editing" || !aiDraft.editingText.trim())
        return state;
      return updateAiDraft(state, {
        ...aiDraft,
        text: aiDraft.editingText,
        status: "available",
        origin: "edited",
      });
    case "aiEditCancel":
      if (aiDraft?.status !== "editing") return state;
      return updateAiDraft(state, {
        ...aiDraft,
        editingText: aiDraft.text,
        status: "available",
      });
    case "aiSetPreferences":
      if (aiDraft?.status !== "available") return state;
      return updateAiDraft(state, {
        ...aiDraft,
        preferences: action.preferences,
      });
    case "aiApplyPreferences": {
      const suggestion = state.aiSuggestions[conversation.id];
      if (aiDraft?.status !== "available" || !suggestion) return state;
      const text = formatMockSuggestion(
        suggestion,
        conversation,
        aiDraft.preferences,
      );
      return updateAiDraft(state, {
        ...aiDraft,
        text,
        editingText: text,
        appliedPreferences: { ...aiDraft.preferences },
        origin: "customized",
      });
    }
    case "aiToggleCustomization":
      if (!aiDraft) return state;
      return updateAiDraft(state, {
        ...aiDraft,
        customizationOpen: !aiDraft.customizationOpen,
      });
    case "aiToggleContext":
      if (!aiDraft) return state;
      return updateAiDraft(state, {
        ...aiDraft,
        showContext: !aiDraft.showContext,
      });
    case "aiIgnore":
      if (aiDraft?.status !== "available") return state;
      return updateAiDraft(state, { ...aiDraft, status: "ignored" });
    case "aiApprove": {
      if (aiDraft?.status !== "available" || !aiDraft.text.trim()) return state;
      const next = appendMockMessage(
        state,
        conversation,
        aiDraft.text,
        action.messageId,
        action.sentAt,
        aiDraft.id,
      );
      if (next === state) return state;
      return updateAiDraft(next, {
        ...aiDraft,
        status: "approved",
        approvedMessageId: action.messageId,
      });
    }
  }
}
