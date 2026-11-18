import { DesignIcon } from "../ui/DesignIcon";

export function MobileInboxHeader() {
  return (
    <header className="h-[108px] shrink-0 bg-deep px-5 pt-[18px] text-white xl:hidden">
      <div className="flex h-[39px] items-center justify-between">
        <div className="flex items-center gap-[9px]">
          <DesignIcon name="logo" size={31} />
          <span className="text-[24px] leading-[35px] font-semibold">
            brevra
          </span>
        </div>
        <button
          type="button"
          disabled
          aria-label="Indstillinger (kommer senere)"
          className="flex size-[38px] items-center justify-center rounded-[11px] bg-deep-active"
        >
          <DesignIcon name="mobileSettings" />
        </button>
      </div>
      <p className="mt-2 text-[11px] leading-4 text-sidebar-text">
        En indbakke. Flere kanaler.
      </p>
    </header>
  );
}
