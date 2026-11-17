import { useState } from 'react'
import { Brand } from './Brand'
import { Sidebar } from './Sidebar'
import { WorkspacePlaceholder } from './WorkspacePlaceholder'
import type { WorkspaceView } from './navigation'

const mobileViews: { id: WorkspaceView; label: string }[] = [
  { id: 'inbox', label: 'Indbakke' },
  { id: 'conversation', label: 'Samtale' },
  { id: 'assistant', label: 'AI-forslag' },
]

export function AppLayout() {
  const [mobileView, setMobileView] = useState<WorkspaceView>('inbox')
  return (
    <>
      <a href="#workspace" className="sr-only fixed top-3 left-3 z-50 rounded-lg bg-white p-3 text-primary focus:not-sr-only">Gå til indhold</a>
      <div className="xl:grid xl:h-dvh xl:grid-cols-[190px_minmax(0,1fr)] xl:overflow-hidden">
        <Sidebar />
        <div className="flex min-h-dvh min-w-0 flex-col xl:min-h-0">
          <header className="bg-deep px-5 py-4 text-white xl:hidden"><Brand /></header>
          <main id="workspace" tabIndex={-1} className="min-h-0 flex-1 xl:grid xl:grid-cols-[336px_minmax(0,1fr)_400px]">
            <div id="inbox" className={`${mobileView === 'inbox' ? 'block' : 'hidden'} h-full min-w-0 overflow-y-auto border-r border-line xl:block`}>
              <WorkspacePlaceholder title="Smart indbakke" description="En samlet oversigt over dine henvendelser.">Her kommer samtalelisten med søgning og filtre.</WorkspacePlaceholder>
            </div>
            <div className={`${mobileView === 'conversation' ? 'block' : 'hidden'} h-full min-w-0 overflow-y-auto border-r border-line xl:block`}>
              <WorkspacePlaceholder title="Samtale" description="Beskeder og svar samlet ét sted.">Her kommer samtalehistorikken og feltet til at skrive et svar.</WorkspacePlaceholder>
            </div>
            <div className={`${mobileView === 'assistant' ? 'block' : 'hidden'} h-full min-w-0 overflow-y-auto xl:block`}>
              <WorkspacePlaceholder title="Svarassistent" description="AI hjælper dig med at forberede et svar." assistant>
                Her kommer dit AI-forslag til svar.
                <p className="mt-3">AI sender ikke beskeder uden din godkendelse.</p>
              </WorkspacePlaceholder>
            </div>
          </main>
          <nav aria-label="Visning på mobil" className="sticky bottom-0 flex shrink-0 gap-2 border-t border-line bg-white px-4 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] xl:hidden">
            {mobileViews.map(({ id, label }) => (
              <button key={id} type="button" onClick={() => setMobileView(id)} aria-pressed={mobileView === id} className={`min-h-[48px] flex-1 rounded-[10px] px-2 text-[12px] font-semibold ${mobileView === id ? 'bg-mint-soft text-primary' : 'text-muted hover:bg-panel'}`}>{label}</button>
            ))}
          </nav>
        </div>
      </div>
    </>
  )
}
