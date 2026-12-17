import type { Summary } from "../../features/live/api";
import type { IconName } from "../ui/DesignIcon";

export type WorkspaceView = "inbox" | "conversation" | "assistant";
export type InboxScope = "inbox" | "needs-reply" | "processed" | Summary["channel"];
type NavigationItem = { id: InboxScope; label: string; icon: IconName };

export const navigationItems: NavigationItem[] = [
  { id: "inbox", label: "Indbakke", icon: "inbox" },
  { id: "needs-reply", label: "Kræver svar", icon: "clock" },
  { id: "processed", label: "Behandlet", icon: "check" },
];
export const channels: NavigationItem[] = [
  { id: "email", label: "E-mail", icon: "email" },
  { id: "linkedin", label: "LinkedIn", icon: "linkedin" },
];
