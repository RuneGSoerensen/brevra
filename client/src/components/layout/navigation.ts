import type { IconName } from '../ui/DesignIcon'

export type WorkspaceView = 'inbox' | 'conversation' | 'assistant'
type NavigationItem = { id: string; label: string; icon: IconName; count?: number }

// Reference counts only; replace with conversation data in the inbox task.
export const navigationItems: NavigationItem[] = [
  { id: 'inbox', label: 'Indbakke', icon: 'inbox' },
  { id: 'needs-reply', label: 'Kræver svar', icon: 'clock', count: 5 },
  { id: 'drafts', label: 'AI-udkast', icon: 'sparkles', count: 8 },
  { id: 'processed', label: 'Behandlet', icon: 'check' },
]
export const channels: NavigationItem[] = [
  { id: 'email', label: 'E-mail', icon: 'email' },
  { id: 'linkedin', label: 'LinkedIn', icon: 'linkedin' },
  { id: 'instagram', label: 'Instagram', icon: 'instagram' },
  { id: 'messenger', label: 'Messenger', icon: 'messenger' },
  { id: 'whatsapp', label: 'WhatsApp', icon: 'whatsapp' },
  { id: 'sms', label: 'SMS', icon: 'sms' },
]
