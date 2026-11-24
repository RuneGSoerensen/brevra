export type AiTone = "casual" | "professional" | "friendly";
export type AiLength = "short" | "normal" | "detailed";
export type AiPreferences = { tone: AiTone; length: AiLength };
export type AiDraftStatus = "available" | "editing" | "approved" | "ignored";

export type AiDraftCommand =
  | {
      type:
        | "aiEditStart"
        | "aiEditSave"
        | "aiEditCancel"
        | "aiApplyPreferences"
        | "aiToggleCustomization"
        | "aiToggleContext"
        | "aiIgnore";
    }
  | { type: "aiEditChange"; text: string }
  | { type: "aiSetPreferences"; preferences: AiPreferences };

export type MockAiSuggestion = {
  id: string;
  conversationId: string;
  replies: Record<AiLength, string>;
  context: readonly string[];
  review: string;
};

export type AiDraft = {
  id: string;
  conversationId: string;
  basedOnMessageId: string | null;
  text: string;
  editingText: string;
  status: AiDraftStatus;
  origin: "mock" | "edited" | "customized";
  preferences: AiPreferences;
  appliedPreferences: AiPreferences;
  customizationOpen: boolean;
  showContext: boolean;
  approvedMessageId?: string;
};
