import { Brand } from "./Brand";
import { channels, navigationItems } from "./navigation";
import { DesignIcon } from "../ui/DesignIcon";

export function Sidebar({
  counts,
}: {
  counts: { needsReply: number; drafts: number };
}) {
  return (
    <aside
      aria-label="Brevra navigation"
      className="hidden h-dvh flex-col overflow-y-auto bg-deep pl-[10px] text-sidebar-text xl:flex"
    >
      <div className="text-white">
        <Brand />
      </div>
      <nav aria-label="Indbakker" className="mt-[38px] flex flex-col gap-[5px]">
        {navigationItems.map(({ id, label, icon }) => {
          const count =
            id === "needs-reply"
              ? counts.needsReply
              : id === "drafts"
                ? counts.drafts
                : undefined;
          return (
            <a
              key={id}
              href={id === "inbox" ? "#inbox" : undefined}
              aria-disabled={id !== "inbox" || undefined}
              title={id !== "inbox" ? "Kommer senere" : undefined}
              aria-current={id === "inbox" ? "page" : undefined}
              className={`flex h-[42px] shrink-0 items-center gap-[9px] rounded-[12px] px-[10px] text-[12px] leading-[17px] transition-colors hover:bg-deep-active ${id === "inbox" ? "bg-deep-active font-semibold text-mint-bright" : ""}`}
            >
              <DesignIcon name={icon} />
              <span>{label}</span>
              {count !== undefined && (
                <span
                  aria-label={`${count} ${label.toLowerCase()}`}
                  className="flex h-[25px] min-w-[24px] items-center justify-center rounded-[9px] bg-deep-active px-[5px] text-[11px] leading-4 font-semibold text-mint-bright"
                >
                  {count}
                </span>
              )}
            </a>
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
          {channels.map(({ id, label, icon }) => (
            <li key={id}>
              <a
                aria-disabled="true"
                title="Kanalfiltre kommer senere"
                className="flex h-[36px] items-center gap-[9px] rounded-[9px] p-[2px] text-[12px] leading-[17px] transition-colors hover:bg-deep-active"
              >
                <span className="flex size-[29px] shrink-0 items-center justify-center rounded-[9px] border border-line bg-white">
                  <DesignIcon name={icon} />
                </span>
                {label}
              </a>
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
