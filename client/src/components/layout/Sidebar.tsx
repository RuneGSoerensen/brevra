import { Brand } from "./Brand";
import { channels, navigationItems, type InboxScope } from "./navigation";
import { DesignIcon } from "../ui/DesignIcon";

export function Sidebar({
  onSettings,
  logoutControl,
  needsReplyCount,
  scope,
  onScopeChange,
}: {
  scope: InboxScope;
  onScopeChange: (scope: InboxScope) => void;
  needsReplyCount: number;
  onSettings: () => void;
  logoutControl: React.ReactNode;
}) {
  return (
    <aside
      aria-label="Brevra navigation"
      className="hidden h-full flex-col overflow-y-auto bg-deep pl-[10px] text-sidebar-text xl:flex"
    >
      <div className="text-white">
        <Brand />
      </div>
      <nav aria-label="Indbakker" className="mt-[38px] flex flex-col gap-[5px]">
        {navigationItems.map(({ id, label, icon }) => (
          <button
            type="button"
            key={id}
            onClick={() => onScopeChange(id)}
            aria-pressed={scope === id}
            className={`flex h-[42px] shrink-0 items-center gap-[9px] rounded-[12px] px-[10px] text-[12px] leading-[17px] transition-colors hover:bg-deep-active ${scope === id ? "bg-deep-active font-semibold text-mint-bright" : ""}`}
          >
            <DesignIcon name={icon} />
            <span>{label}</span>
            {id === "needs-reply" && (
              <span
                title="Blandt indlæste samtaler"
                aria-label={`${needsReplyCount} ${label.toLowerCase()} blandt indlæste samtaler`}
                className="flex h-[25px] min-w-[24px] items-center justify-center rounded-[9px] bg-deep-active px-[5px] text-[11px] leading-4 font-semibold text-mint-bright"
              >
                {needsReplyCount}
              </span>
            )}
          </button>
        ))}
      </nav>
      <nav aria-labelledby="channels-heading" className="mt-[33px]">
        <h2
          id="channels-heading"
          className="mb-[5px] text-[10px] leading-[15px] font-semibold"
        >
          KANALER
        </h2>
        <ul className="flex flex-col gap-[5px]">
          {channels.map(({ id, label, icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => onScopeChange(id)}
                aria-pressed={scope === id}
                className="flex w-full aria-pressed:bg-deep-active aria-pressed:text-mint-bright h-[36px] items-center gap-[9px] rounded-[9px] p-[2px] text-[12px] leading-[17px] transition-colors hover:bg-deep-active"
              >
                <span className="flex size-[29px] shrink-0 items-center justify-center rounded-[9px] border border-line bg-white">
                  <DesignIcon name={icon} />
                </span>
                {label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onSettings}
        className="mt-auto flex h-[42px] shrink-0 items-center gap-[9px] rounded-[11px] px-[10px] text-[12px] leading-[17px] hover:bg-deep-active"
      >
        <DesignIcon name="settings" />
        Indstillinger
      </button>
      {logoutControl}
    </aside>
  );
}
