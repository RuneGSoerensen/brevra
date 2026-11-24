import type {
  AiDraft,
  AiPreferences,
  AiTone,
  AiLength,
  MockAiSuggestion,
} from "../../types/ai";
import type { Conversation } from "../../types/messaging";

export const toneLabels: Record<AiTone, string> = {
  casual: "Afslappet",
  professional: "Professionel",
  friendly: "Venlig",
};
export const lengthLabels: Record<AiLength, string> = {
  short: "Kort",
  normal: "Normal",
  detailed: "Uddybende",
};

export function formatMockSuggestion(
  suggestion: MockAiSuggestion,
  conversation: Conversation,
  preferences: AiPreferences,
) {
  const name = conversation.sender.name.split(" ")[0];
  const greeting =
    preferences.tone === "casual" ? `Hej ${name}!` : `Hej ${name},`;
  const introduction =
    preferences.tone === "friendly" ? "Dejligt at høre fra dig. " : "";
  const closing =
    preferences.tone === "casual"
      ? "Mvh."
      : preferences.tone === "friendly"
        ? "De bedste hilsner"
        : "Venlig hilsen";
  return `${greeting}\n\n${introduction}${suggestion.replies[preferences.length]}\n\n${closing}`;
}

export function createAiDraft(
  suggestion: MockAiSuggestion,
  conversation: Conversation,
): AiDraft {
  const preferences: AiPreferences = { tone: "professional", length: "normal" };
  const latest = [...conversation.messages].sort(
    (a, b) => Date.parse(b.sentAt) - Date.parse(a.sentAt),
  )[0];
  const text = formatMockSuggestion(suggestion, conversation, preferences);
  return {
    id: suggestion.id,
    conversationId: conversation.id,
    basedOnMessageId: latest?.id ?? null,
    text,
    editingText: text,
    status: "available",
    origin: "mock",
    preferences,
    appliedPreferences: preferences,
    customizationOpen: false,
    showContext: false,
  };
}

export function isAiDraftPending(draft: AiDraft | undefined) {
  return draft?.status === "available" || draft?.status === "editing";
}

export function aiStatusLabel(draft: AiDraft) {
  switch (draft.status) {
    case "editing":
      return "Redigerer udkast · Ikke godkendt";
    case "approved":
      return "Godkendt · Sendt i lokal prototype";
    case "ignored":
      return "AI-forslag ignoreret";
    case "available":
      return draft.origin === "edited"
        ? "Redigeret udkast · Afventer godkendelse"
        : "AI-udkast klar · Afventer godkendelse";
  }
}
