import React, { useEffect } from "react";
import { ArrowLeft, CopyPlus, Plus, RotateCcw, Save, Trash2 } from "lucide-react";

export function calcUzs(amount: string, currency: "UZS" | "USD", rate: string): number {
  const a = Number(amount || 0);
  const r = currency === "USD" ? Number(rate || 1) : 1;
  return Math.round(a * r * 100) / 100;
}

export function RowActionButtons({
  rowIndex,
  canDelete,
  onDuplicate,
  onDelete,
}: {
  rowIndex: number;
  canDelete: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center justify-center gap-0.5 px-1">
      <button
        type="button"
        onClick={onDuplicate}
        title="Qatorni pastga nusxalash"
        aria-label={`${rowIndex + 1}-qatorni nusxalash`}
        className="inline-flex items-center justify-center min-w-[26px] min-h-[26px] rounded text-[#107C41] hover:bg-emerald-50"
      >
        <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        disabled={!canDelete}
        onClick={onDelete}
        title="Qatorni o'chirish"
        aria-label={`${rowIndex + 1}-qatorni o'chirish`}
        className="inline-flex items-center justify-center min-w-[26px] min-h-[26px] rounded text-[#B91C1C] hover:bg-red-50 disabled:opacity-30"
      >
        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

interface ExcelSheetFrameProps {
  title: string;
  subtitle?: string;
  rowCount: number;
  readyCount: number;
  saving: boolean;
  error: string;
  onAddRow: (count?: number) => void;
  onClear: () => void;
  onSubmit: (e: React.FormEvent) => void;
  subHeader?: React.ReactNode;
  docHeader?: React.ReactNode;
  onBackToList?: () => void;
  children: React.ReactNode;
}

export function ExcelSheetFrame({
  title,
  subtitle,
  rowCount,
  readyCount,
  saving,
  error,
  onAddRow,
  onClear,
  onSubmit,
  subHeader,
  docHeader,
  onBackToList,
  children,
}: ExcelSheetFrameProps) {
  useEffect(() => {
    if (!onBackToList) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]')) return;
      const expanded = document.querySelector('[aria-expanded="true"]');
      if (expanded) return;
      onBackToList();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onBackToList]);

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !saving) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
      return;
    }
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const tr = target.closest("tbody tr");
    if (!tr) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
      const dupBtn = tr.querySelector<HTMLButtonElement>('button[title*="nusxalash"]');
      if (dupBtn) {
        e.preventDefault();
        dupBtn.click();
      }
      return;
    }

    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && target.tagName === "INPUT" && !e.defaultPrevented) {
      if (target.getAttribute("aria-expanded") === "true") return;
      const td = target.closest("td");
      if (!td) return;
      const colIdx = Array.from(tr.children).indexOf(td);
      const nextTr = (e.key === "ArrowDown" ? tr.nextElementSibling : tr.previousElementSibling) as HTMLElement | null;
      const nextTd = nextTr?.children[colIdx] as HTMLElement | undefined;
      const focusable = nextTd?.querySelector<HTMLElement>("input:not([disabled]), button:not([disabled]), select:not([disabled])");
      if (focusable) {
        e.preventDefault();
        focusable.focus();
      }
    }
  };

  return (
    <form
      onSubmit={onSubmit}
      onKeyDown={handleGridKeyDown}
      className="surface-card"
    >
      {/* Excel Sheet Toolbar */}
      <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          {onBackToList && (
            <button
              type="button"
              onClick={onBackToList}
              className="excel-btn-secondary text-[12px] py-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Ro&apos;yxatga</span>
            </button>
          )}
          <div>
            <h2 className="font-bold text-[13.5px] text-slate-900">{title}</h2>
            {subtitle && <p className="text-[11.5px] text-slate-600">{subtitle}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {subHeader}
          <button
            type="button"
            onClick={() => onAddRow(1)}
            className="excel-btn-secondary text-[12px] py-1"
          >
            <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
            <span>Qator</span>
          </button>
          <button
            type="button"
            onClick={() => onAddRow(5)}
            className="excel-btn-secondary text-[12px] py-1"
          >
            <span>+5 qator</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            className="excel-btn-secondary text-[12px] py-1"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tozalash</span>
          </button>
          <button
            type="submit"
            disabled={saving}
            className="excel-btn-primary text-[12.5px] py-1 px-3.5"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {saving
                ? "Saqlanmoqda..."
                : `Saqlash (${readyCount || rowCount} ta qator)`}
            </span>
          </button>
        </div>
      </div>

      {/* Optional 1C-style Document Header */}
      {docHeader}

      {error && (
        <div role="alert" className="mx-3 my-2 rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px] font-medium">
          {error}
        </div>
      )}

      {/* Spreadsheet Grid */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse excel-entry-table">{children}</table>
      </div>

      <div className="px-3.5 py-2 bg-[#F8FAFC] border-t border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-600">
        <span>
          <strong>Maslahat:</strong>{" "}
          <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded">Tab</kbd> /{" "}
          <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded">↑↓</kbd> kataklar ·{" "}
          <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded">Ctrl+D</kbd> nusxa ·{" "}
          <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded">Ctrl+Enter</kbd> saqlash
          {onBackToList && (
            <>
              {" "}· <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded">Esc</kbd> ro&apos;yxatga
            </>
          )}
        </span>
        <span className="tabular-nums">
          Jami qator: <strong>{rowCount}</strong> · To&apos;ldirilgan: <strong className="text-[#107C41]">{readyCount}</strong>
        </span>
      </div>
    </form>
  );
}
