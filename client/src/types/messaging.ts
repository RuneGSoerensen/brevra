export type Channel =
  | "email"
  | "linkedin"
  | "instagram"
  | "messenger"
  | "whatsapp"
  | "sms";

export type Message = {
  id: string;
  conversationId: string;
  direction: "incoming" | "outgoing";
  body: string;
  sentAt: string;
  // Only locally appended demo messages have this marker; it is not delivery.
  delivery?: "mock";
  aiDraftId?: string;
};

export type Conversation = {
  id: string;
  sender: { id: string; name: string };
  channel: Channel;
  subject: string;
  messages: readonly Message[];
  isUnread: boolean;
  isPriority: boolean;
  needsReply: boolean;
  hasAiDraft: boolean;
  status: "open" | "resolved" | "concept";
};
