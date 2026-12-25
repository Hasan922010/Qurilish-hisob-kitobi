import React, { useEffect, useId, useRef } from "react";
import { Download, FileText, Plus, RefreshCw, RotateCcw, Search, X } from "lucide-react";
import { shiftDateISO, todayISO } from "../utils/format";

interface ListShellProps {
  title: string;
  subtitle?: string;
  createLabel?: string;
  onCreate?: () => void;
  extraActions?: React.ReactNode;
  onRefresh?: () => void;
  onExcel?: () => void;
  onPdf?: () => void;
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  dateFrom?: string;
  dateTo?: string;
  onDateRangeChange?: (from: string, to: string) => void;
  showCancelled?: boolean;
  onShowCancelledChange?: (checked: boolean) => void;
  extraFilters?: React.ReactNode;
  onResetFilters?: () => void;
  hasActiveFilters?: boolean;
  summaryBar?: React.ReactNode;
  subTabs?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function useInsertHotkey(onInsert?: () => void, enabled = true) {
  useEffect(() => {
    if (!onInsert || !enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Insert" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role="dialog"]')) {
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) {
        return;
      }
      e.preventDefault();
      onInsert();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onInsert, enabled]);
}

/** Unified 1C-style "Forma Spiska" frame: command bar + filters + summary + dense grid. */
export function ListShell({
  title,
  subtitle,
  createLabel = "Yaratish",
  onCreate,
  extraActions,
  onRefresh,
  onExcel,
  onPdf,
  search,
  onSearchChange,
  searchPlaceholder = "Izlab topish...",
  dateFrom,
  dateTo,
  onDateRangeChange,
  showCancelled,
  onShowCancelledChange,
  extraFilters,
  onResetFilters,
  hasActiveFilters,
  summaryBar,
  subTabs,
  footer,
  children,
}: ListShellProps) {
  const uid = useId();
  const today = todayISO();
  const yesterday = shiftDateISO(today, -1);
  const monthStart = `${today.slice(0, 7)}-01`;

  useInsertHotkey(onCreate, Boolean(onCreate));

  return (
    <div className="space-y-3">
      {/* 1C Command Bar & Quick Filters */}
      <div className="surface-card p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[16.5px] font-bold text-slate-900">{title}</h1>
            {subtitle && <p className="text-[11.5px] text-slate-600">{subtitle}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {onCreate && (
              <button type="button" onClick={onCreate} className="excel-btn-primary" title="Yangi yozuv (Insert)">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{createLabel}</span>
              </button>
            )}
            {extraActions}
            {onRefresh && (
              <button type="button" onClick={onRefresh} className="excel-btn-secondary" title="Yangilash">
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Yangilash</span>
              </button>
            )}
            {onExcel && (
              <button type="button" onClick={onExcel} className="excel-btn-secondary">
                <Download className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                <span>Excel</span>
              </button>
            )}
            {onPdf && (
              <button type="button" onClick={onPdf} className="excel-btn-secondary">
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>PDF</span>
              </button>
            )}
          </div>
        </div>

        {(onSearchChange || onDateRangeChange || extraFilters || onShowCancelledChange !== undefined) && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0]">
            {onDateRangeChange && (
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    ["Bugun", today, today],
                    ["Kecha", yesterday, yesterday],
                    ["Shu oy", monthStart, today],
                    ["Barchasi", "", ""],
                  ] as const
                ).map(([lbl, f, t]) => {
                  const active = (dateFrom ?? "") === f && (dateTo ?? "") === t;
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => onDateRangeChange(f, t)}
                      className={`px-2 py-1 min-h-[36px] md:min-h-0 rounded-[4px] border text-[11.5px] font-medium ${
                        active
                          ? "bg-[#ECFDF5] border-[#107C41] text-[#0B5C2F]"
                          : "bg-white border-[#CBD5E1] text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
                <input
                  id={`df-${uid}`}
                  type="date"
                  value={dateFrom ?? ""}
                  onChange={(e) => onDateRangeChange(e.target.value, dateTo ?? "")}
                  aria-label="Boshlanish sanasi"
                  className="excel-input text-[12px] py-1"
                />
                <span className="text-slate-400 text-[12px]">—</span>
                <input
                  id={`dt-${uid}`}
                  type="date"
                  value={dateTo ?? ""}
                  onChange={(e) => onDateRangeChange(dateFrom ?? "", e.target.value)}
                  aria-label="Tugash sanasi"
                  className="excel-input text-[12px] py-1"
                />
              </div>
            )}

            {extraFilters}

            {onSearchChange && (
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
                <input
                  id={`q-${uid}`}
                  type="text"
                  value={search ?? ""}
                  onChange={(e) => onSearchChange(e.target.value)}
                  aria-label={searchPlaceholder}
                  placeholder={searchPlaceholder}
                  className="excel-input text-[12px] pl-8 py-1 w-full"
                />
              </div>
            )}

            {onShowCancelledChange && (
              <label htmlFor={`canc-${uid}`} className="inline-flex items-center gap-1.5 text-[12px] text-slate-700 cursor-pointer">
                <input
                  id={`canc-${uid}`}
                  type="checkbox"
                  checked={Boolean(showCancelled)}
                  onChange={(e) => onShowCancelledChange(e.target.checked)}
                />
                <span>Bekor qilinganlar</span>
              </label>
            )}

            {onResetFilters && hasActiveFilters && (
              <button type="button" onClick={onResetFilters} className="excel-btn-secondary text-[11.5px] py-1">
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Tozalash</span>
              </button>
            )}
          </div>
        )}
      </div>

      {summaryBar}
      {subTabs}

      <div className="surface-card overflow-x-auto">{children}</div>
      {footer}
    </div>
  );
}

/** Focus the primary form field inside a modal body without ever hitting the header close button. */
export function focusFirstFormField(container: HTMLElement | null) {
  if (!container) return;
  const el =
    container.querySelector<HTMLElement>("[data-autofocus]") ??
    container.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled])") ??
    container.querySelector<HTMLElement>("textarea:not([disabled]), select:not([disabled])");
  el?.focus();
}

/** Keep Tab navigation trapped inside an open dialog container. */
export function trapFocusOnTab(container: HTMLElement | null, e: KeyboardEvent) {
  if (e.key !== "Tab" || !container) return;
  const focusables = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  if (focusables.length === 0) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Uniform 1C-style modal dialog for "Forma Elementa / Forma Dokumenta". */
export function FormaModal({
  open,
  title,
  subtitle,
  onClose,
  maxWidthClass = "max-w-2xl",
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => focusFirstFormField(bodyRef.current), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      trapFocusOnTab(dialogRef.current, e);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      if (prevFocusRef.current?.isConnected) prevFocusRef.current.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/45 flex items-start justify-center pt-[6vh] p-4 overflow-y-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        className={`w-full ${maxWidthClass} rounded-[6px] border border-[#CBD5E1] bg-white shadow-xl overflow-hidden my-auto`}
      >
        <div className="px-4 py-2.5 bg-[#ECFDF5] border-b border-[#CBD5E1] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[14.5px] font-bold text-[#0B5C2F] truncate">{title}</h2>
            {subtitle && <p className="text-[11.5px] text-slate-600 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Oynani yopish"
            className="min-w-[30px] min-h-[30px] rounded-[4px] flex items-center justify-center text-slate-600 hover:bg-emerald-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div ref={bodyRef} className="p-4">{children}</div>
      </div>
    </div>
  );
}
