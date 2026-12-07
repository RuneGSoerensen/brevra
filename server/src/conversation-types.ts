export type Conversation = {
  id: string;
  subject: string | null;
  status: "open" | "resolved";
  isUnread: boolean;
  isPriority: boolean;
  needsReply: boolean;
  contactId: string;
  contactDisplayName: string | null;
  connectedAccountId: string;
  channel: "email" | "linkedin";
  lastMessagePreview: string | null;
  lastMessageAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type Message = {
  id: string;
  conversationId: string;
  direction: "incoming" | "outgoing";
  body: string;
  status: "received" | "pending" | "sent" | "failed";
  sentAt: Date | null;
  createdAt: Date;
};

export type Page = { limit: number; offset: number };
