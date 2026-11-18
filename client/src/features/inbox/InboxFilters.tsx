import type { InboxFilter } from "./inboxUtils";

const filters: { id: InboxFilter; label: string; width: string }[] = [
  { id: "priority", label: "Prioriteret", width: "w-[104px] xl:w-[93px]" },
  { id: "all", label: "Alle", width: "w-[74px] xl:w-[67px]" },
  { id: "unanswered", label: "Ubesvarede", width: "w-[122px] xl:w-[116px]" },
];

export function InboxFilters({
  value,
  onChange,
}: {
  value: InboxFilter;
  onChange: (filter: InboxFilter) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Filtrér samtaler"
      className="mt-3 flex min-h-[34px] gap-2 xl:mt-[10px] xl:min-h-[30px] xl:gap-[7px]"
    >
      {filters.map(({ id, label, width }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`${width} h-[34px] min-w-0 shrink rounded-[9px] px-1 text-[11px] leading-4 font-semibold xl:h-[25px] ${value === id ? "bg-mint-soft text-mint-ink" : "bg-panel text-muted hover:bg-mint-soft"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
