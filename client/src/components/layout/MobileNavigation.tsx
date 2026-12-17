import { DesignIcon } from "../ui/DesignIcon";
import type { WorkspaceView } from "./navigation";

type Props = {
  onSettings: () => void;
  view: WorkspaceView;
  onViewChange: (view: WorkspaceView) => void;
};

export function MobileNavigation({ view, onViewChange, onSettings }: Props) {
  return (
    <nav
      aria-label="Primær navigation"
      className="flex shrink-0 justify-between bg-deep px-4 py-[8.5px] pb-[max(8.5px,env(safe-area-inset-bottom))] text-sidebar-text xl:hidden"
    >
      <button
        type="button"
        onClick={() => onViewChange("inbox")}
        aria-pressed={view === "inbox"}
        className={`flex h-[57px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg text-[11px] leading-4 ${view === "inbox" ? "font-semibold text-mint-bright" : ""}`}
      >
        <DesignIcon name="inbox" />
        Indbakke
      </button>
      <button
        type="button"
        onClick={() => onViewChange("assistant")}
        aria-pressed={view === "assistant"}
        className={`flex h-[57px] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg text-[11px] leading-4 ${view === "assistant" ? "font-semibold text-mint-bright" : ""}`}
      >
        <DesignIcon name="sparkles" />
        AI-udkast
      </button>
      <button
        type="button"
        onClick={onSettings}
        aria-haspopup="dialog"
        className="flex h-[57px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] leading-4"
      >
        <DesignIcon name="mobileSettingsBottom" />
        Indstillinger
      </button>
    </nav>
  );
}
