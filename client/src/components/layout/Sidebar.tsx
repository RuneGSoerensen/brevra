import { Brand } from "./Brand";
import { channels, navigationItems, type InboxScope } from "./navigation";
import { DesignIcon } from "../ui/DesignIcon";

export function Sidebar({
  counts,
  live = false,
  scope,
  onScopeChange,
}: {
  scope: InboxScope;
  onScopeChange: (scope: InboxScope) => void;
  counts: { needsReply: number; drafts: number };
  live?: boolean;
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
        {navigationItems
          .filter((item) => !live || item.id !== "drafts")
          .map(({ id, label, icon }) => {
            const count =
              id === "needs-reply"
                ? counts.needsReply
                : id === "drafts"
                  ? counts.drafts
                  : undefined;
            return (
              <button
                type="button"
                key={id}
                onClick={() => onScopeChange(id)}
                aria-pressed={scope === id}
                className={`flex h-[42px] shrink-0 items-center gap-[9px] rounded-[12px] px-[10px] text-[12px] leading-[17px] transition-colors hover:bg-deep-active ${scope === id ? "bg-deep-active font-semibold text-mint-bright" : ""}`}
              >
                <DesignIcon name={icon} />
                <span>{label}</span>
                {count !== undefined && (
                  <span
                    title={live ? "Blandt indlæste samtaler" : undefined}
                    aria-label={`${count} ${label.toLowerCase()}${live ? " blandt indlæste samtaler" : ""}`}
                    className="flex h-[25px] min-w-[24px] items-center justify-center rounded-[9px] bg-deep-active px-[5px] text-[11px] leading-4 font-semibold text-mint-bright"
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
      </nav>
      <nav aria-labelledby="channels-heading" className="mt-[33px]">
        <h2
          id="channels-heading"
          className="mb-[5px] text-[10px] leading-[15px] font-semibold"
        >
          KANALER
        </h2>
        <ul className="flex flex-col gap-[5px]">
          {channels
            .filter(
              (item) => !live || item.id === "email" || item.id === "linkedin",
            )
            .map(({ id, label, icon }) => (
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
      <a
        aria-disabled="true"
        title="Indstillinger kommer senere"
        className="mt-auto flex h-[42px] shrink-0 items-center gap-[9px] rounded-[11px] px-[10px] text-[12px] leading-[17px] hover:bg-deep-active"
      >
        <DesignIcon name="settings" />
        Indstillinger
      </a>
    </aside>
  );
}
