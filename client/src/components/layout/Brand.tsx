import { DesignIcon } from '../ui/DesignIcon'

export function Brand() {
  return (
    <div>
      <div className="flex h-[52px] items-center gap-[9px]">
        <DesignIcon name="logo" />
        <span className="text-[26px] leading-[38px] font-semibold">brevra</span>
      </div>
      <p className="mt-[5px] text-[10px] leading-[15px] text-sidebar-text">En indbakke. Flere kanaler.</p>
    </div>
  )
}
