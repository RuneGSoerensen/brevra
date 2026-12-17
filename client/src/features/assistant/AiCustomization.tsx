import type { AiLength, AiPreferences, AiTone } from "../../types/ai";
import { DesignIcon } from "../../components/ui/DesignIcon";
import { toneLabels, lengthLabels } from "./aiDraftUtils";

export function ReplyPreferences({
  preferences,
  open,
  pending,
  disabled,
  onToggle,
  onChange,
}: {
  preferences: AiPreferences;
  open: boolean;
  pending: boolean;
  disabled: boolean;
  onToggle: () => void;
  onChange: (value: AiPreferences) => void;
}) {
  return (
    <div className="shrink-0 rounded-[13px] border border-line bg-white shadow-card">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="ai-customization"
        onClick={onToggle}
        className="flex min-h-[57px] w-full items-center justify-between gap-2 rounded-[13px] px-[15px] py-2 text-left xl:min-h-[72px] xl:px-4 xl:py-3"
      >
        <span className="min-w-0">
          <span className="block text-[13px] leading-[19px] font-semibold">
            Tilpas svar
          </span>
          <span className="mt-[3px] block text-[11px] leading-4 text-muted">
            {toneLabels[preferences.tone]} tone ·{" "}
            {lengthLabels[preferences.length]} længde
            {pending ? " · Ikke anvendt" : ""}
          </span>
        </span>
        <span className={`shrink-0 ${open ? "-rotate-90" : "rotate-90"}`}>
          <DesignIcon name="chevron" />
        </span>
      </button>
      {open && (
        <div
          id="ai-customization"
          className="space-y-3 border-t border-line p-3"
        >
          <fieldset disabled={disabled} className="min-w-0 disabled:opacity-50">
            <legend className="mb-[7px] text-[11px] leading-4 font-semibold">
              Tone
            </legend>
            <div className="grid grid-cols-3 gap-[7px]">
              {(Object.keys(toneLabels) as AiTone[]).map((tone) => (
                <button
                  key={tone}
                  type="button"
                  aria-pressed={preferences.tone === tone}
                  onClick={() => onChange({ ...preferences, tone })}
                  className="min-h-10 min-w-0 rounded-[9px] border border-line bg-white px-1 py-1 text-[11px] leading-4 [overflow-wrap:anywhere] aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:font-semibold aria-pressed:text-white"
                >
                  {toneLabels[tone]}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset disabled={disabled} className="min-w-0 disabled:opacity-50">
            <legend className="mb-[7px] text-[11px] leading-4 font-semibold">
              Længde
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(lengthLabels) as AiLength[]).map((length) => (
                <button
                  key={length}
                  type="button"
                  aria-pressed={preferences.length === length}
                  onClick={() => onChange({ ...preferences, length })}
                  className="min-h-10 min-w-0 rounded-[9px] border border-line bg-white px-1 py-1 text-[11px] leading-4 [overflow-wrap:anywhere] aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:font-semibold aria-pressed:text-white"
                >
                  {lengthLabels[length]}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      )}
    </div>
  );
}
