import { useEffect, useId, useRef, useState } from "react";
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Download, FileText } from "lucide-react";
import { todayISO } from "../utils/format";
import {
  buildPeriod,
  formatPeriodSummary,
  shiftPeriod,
  type PeriodMode,
  type PeriodValue,
} from "../utils/dateRange";

interface DatePeriodPickerProps {
  value: PeriodValue;
  onChange: (next: PeriodValue) => void;
  onExportExcel?: () => void;
  onExportPdf?: () => void;
  allowAll?: boolean;
  ariaLabel?: string;
}

const MODE_LABELS: { mode: PeriodMode; label: string }[] = [
  { mode: "day", label: "Kun" },
  { mode: "week", label: "Hafta" },
  { mode: "month", label: "Oy" },
  { mode: "year", label: "Yil" },
  { mode: "range", label: "Oraliq" },
  { mode: "all", label: "Barchasi" },
];

export function DatePeriodPicker({
  value,
  onChange,
  onExportExcel,
  onExportPdf,
  allowAll = true,
  ariaLabel = "Davr va kalendar tanlash",
}: DatePeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dialogId = useId();
  const today = todayISO();
  const anchor = value.dateFrom || value.dateTo || today;
  const currentYear = Number(anchor.slice(0, 4)) || new Date().getFullYear();

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  const canStep = value.mode !== "all" && value.mode !== "range";
  const modes = allowAll ? MODE_LABELS : MODE_LABELS.filter((m) => m.mode !== "all");

  return (
    <div ref={rootRef} className="relative inline-flex items-center gap-1">
      {canStep && (
        <button
          type="button"
          onClick={() => onChange(shiftPeriod(value, -1, today))}
          aria-label="Oldingi davr"
          title="Oldingi davr"
          className="excel-btn-secondary px-1.5"
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}

      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => setOpen((o) => !o)}
        className="excel-btn-secondary px-2.5 text-[12px] font-semibold bg-white"
      >
        <Calendar className="w-3.5 h-3.5 text-[#107C41] shrink-0" aria-hidden="true" />
        <span className="tabular-nums whitespace-nowrap">{formatPeriodSummary(value, today)}</span>
        <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
      </button>

      {canStep && (
        <button
          type="button"
          onClick={() => onChange(shiftPeriod(value, 1, today))}
          aria-label="Keyingi davr"
          title="Keyingi davr"
          className="excel-btn-secondary px-1.5"
        >
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}

      {open && (
        <div
          id={dialogId}
          role="dialog"
          aria-label="Kalendar va hisobot davri"
          className="absolute right-0 top-full mt-1 z-40 w-[300px] sm:w-[325px] bg-white border border-[#94A3B8] rounded-[3px] shadow-xl p-2.5 space-y-2.5"
        >
          {/* Period Mode Selector */}
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 bg-[#F1F5F9] p-1 rounded-[3px] border border-[#CBD5E1]">
            {modes.map((m) => (
              <button
                key={m.mode}
                type="button"
                onClick={() => onChange(buildPeriod(m.mode, anchor))}
                className={`py-1 px-1 text-[11px] font-semibold rounded-[3px] transition-none ${
                  value.mode === m.mode
                    ? "bg-[#107C41] text-white"
                    : "text-slate-700 hover:bg-white"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Mode-Specific Calendar Control */}
          {value.mode === "day" && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Kunni tanlang
                <input
                  type="date"
                  value={anchor}
                  onChange={(e) => e.target.value && onChange(buildPeriod("day", e.target.value))}
                  className="excel-input w-full mt-1"
                />
              </label>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onChange(buildPeriod("day", today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  Bugun
                </button>
                <button
                  type="button"
                  onClick={() => onChange(shiftPeriod(buildPeriod("day", today), -1, today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  Kecha
                </button>
              </div>
            </div>
          )}

          {value.mode === "week" && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Hafta ichidan istalgan kunni tanlang (Du–Ya)
                <input
                  type="date"
                  value={anchor}
                  onChange={(e) => e.target.value && onChange(buildPeriod("week", e.target.value))}
                  className="excel-input w-full mt-1"
                />
              </label>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onChange(buildPeriod("week", today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  Shu hafta
                </button>
                <button
                  type="button"
                  onClick={() => onChange(shiftPeriod(buildPeriod("week", today), -1, today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  O&apos;tgan hafta
                </button>
              </div>
            </div>
          )}

          {value.mode === "month" && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Oyni tanlang
                <input
                  type="month"
                  value={anchor.slice(0, 7)}
                  onChange={(e) => e.target.value && onChange(buildPeriod("month", `${e.target.value}-01`))}
                  className="excel-input w-full mt-1"
                />
              </label>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onChange(buildPeriod("month", today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  Shu oy
                </button>
                <button
                  type="button"
                  onClick={() => onChange(shiftPeriod(buildPeriod("month", today), -1, today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  O&apos;tgan oy
                </button>
              </div>
            </div>
          )}

          {value.mode === "year" && (
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Yilni tanlang
                <select
                  value={currentYear}
                  onChange={(e) => onChange(buildPeriod("year", `${e.target.value}-01-01`))}
                  className="excel-input w-full mt-1 bg-white"
                >
                  {Array.from({ length: 12 }, (_, idx) => new Date().getFullYear() - 5 + idx).map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}-yil
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onChange(buildPeriod("year", today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  Shu yil
                </button>
                <button
                  type="button"
                  onClick={() => onChange(shiftPeriod(buildPeriod("year", today), -1, today))}
                  className="excel-btn-secondary flex-1 justify-center text-[11.5px]"
                >
                  O&apos;tgan yil
                </button>
              </div>
            </div>
          )}

          {value.mode === "range" && (
            <div className="grid grid-cols-2 gap-1.5">
              <label className="block text-[11px] font-semibold text-slate-700">
                Dan:
                <input
                  type="date"
                  value={value.dateFrom}
                  onChange={(e) => onChange({ mode: "range", dateFrom: e.target.value, dateTo: value.dateTo })}
                  className="excel-input w-full mt-0.5 text-[12px]"
                />
              </label>
              <label className="block text-[11px] font-semibold text-slate-700">
                Gacha:
                <input
                  type="date"
                  value={value.dateTo}
                  onChange={(e) => onChange({ mode: "range", dateFrom: value.dateFrom, dateTo: e.target.value })}
                  className="excel-input w-full mt-0.5 text-[12px]"
                />
              </label>
            </div>
          )}

          {value.mode === "all" && (
            <div className="grid grid-cols-2 gap-1">
              <button type="button" onClick={() => onChange(buildPeriod("day", today))} className="excel-btn-secondary justify-center text-[11.5px]">
                Bugun
              </button>
              <button type="button" onClick={() => onChange(buildPeriod("week", today))} className="excel-btn-secondary justify-center text-[11.5px]">
                Shu hafta
              </button>
              <button type="button" onClick={() => onChange(buildPeriod("month", today))} className="excel-btn-secondary justify-center text-[11.5px]">
                Shu oy
              </button>
              <button type="button" onClick={() => onChange(buildPeriod("year", today))} className="excel-btn-secondary justify-center text-[11.5px]">
                Shu yil
              </button>
            </div>
          )}

          {/* Active Range Preview + In-Calendar Excel / PDF Export */}
          <div className="pt-2 border-t border-[#E2E8F0] space-y-1.5">
            <div className="text-[11px] text-slate-600 tabular-nums text-center">
              {value.dateFrom || value.dateTo
                ? `${value.dateFrom || "..."} — ${value.dateTo || "..."}`
                : "Barcha sanalar tanlangan"}
            </div>
            {(onExportExcel || onExportPdf) && (
              <div className="flex items-center gap-1.5">
                {onExportExcel && (
                  <button
                    type="button"
                    onClick={() => {
                      onExportExcel();
                      setOpen(false);
                    }}
                    className="excel-btn-primary flex-1 justify-center text-[12px]"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Excel yuklab olish</span>
                  </button>
                )}
                {onExportPdf && (
                  <button
                    type="button"
                    onClick={() => {
                      onExportPdf();
                      setOpen(false);
                    }}
                    className="excel-btn-secondary flex-1 justify-center text-[12px]"
                  >
                    <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>PDF</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
