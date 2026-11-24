import type { IconName } from "../ui/DesignIcon";

export type WorkspaceView = "inbox" | "conversation" | "assistant";
export type InboxScope = "inbox" | "needs-reply" | "drafts" | "processed" | import("../../types/messaging").Channel;
type NavigationItem = { id: InboxScope; label: string; icon: IconName };

export const navigationItems: NavigationItem[] = [
  { id: "inbox", label: "Indbakke", icon: "inbox" },
  { id: "needs-reply", label: "Kræver svar", icon: "clock" },
  { id: "drafts", label: "AI-udkast", icon: "sparkles" },
  { id: "processed", label: "Behandlet", icon: "check" },
];
export const channels: NavigationItem[] = [
  { id: "email", label: "E-mail", icon: "email" },
  { id: "linkedin", label: "LinkedIn", icon: "linkedin" },
  { id: "instagram", label: "Instagram", icon: "instagram" },
  { id: "messenger", label: "Messenger", icon: "messenger" },
  { id: "whatsapp", label: "WhatsApp", icon: "whatsapp" },
  { id: "sms", label: "SMS", icon: "sms" },
];
