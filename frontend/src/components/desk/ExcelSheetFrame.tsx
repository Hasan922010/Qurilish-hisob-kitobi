import React, { useEffect, useRef } from "react";
import { ArrowLeft, CopyPlus, Plus, RotateCcw, Save, Trash2 } from "lucide-react";

export function calcUzs(amount: string, currency: "UZS" | "USD", rate: string): number {
  const a = Number(amount || 0);
  const r = currency === "USD" ? Number(rate || 1) : 1;
  return Math.round(a * r * 100) / 100;
}

export function calcRowUzs(qty: string, price: string, currency: "UZS" | "USD", rate: string): number {
  const q = Number(qty || 0);
  const p = Number(price || 0);
  const r = currency === "USD" ? Number(rate || 1) : 1;
  return Math.round(q * p * r * 100) / 100;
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
        className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] rounded-[3px] text-[#107C41] hover:bg-emerald-50 transition-none"
      >
        <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        disabled={!canDelete}
        onClick={onDelete}
        title="Qatorni o'chirish"
        aria-label={`${rowIndex + 1}-qatorni o'chirish`}
        className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] rounded-[3px] text-[#B91C1C] hover:bg-red-50 disabled:opacity-30 transition-none"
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
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (!onBackToList) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]')) return;
      const expanded = document.querySelector('[aria-expanded="true"]');
      if (expanded) return;
      const active = document.activeElement;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement) {
        active.blur();
        return;
      }
      onBackToList();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [onBackToList]);

  const getRowCells = (rowEl: Element) =>
    Array.from(
      rowEl.querySelectorAll<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), select:not([disabled]), button[role="combobox"]:not([disabled])'
      )
    );

  const appendAndFocusNewRow = () => {
    const beforeCount = formRef.current?.querySelectorAll("tbody tr").length ?? 0;
    onAddRow(1);
    requestAnimationFrame(() => {
      const rows = formRef.current?.querySelectorAll("tbody tr");
      if (!rows || rows.length === 0) return;
      const targetRow = rows[rows.length > beforeCount ? rows.length - 1 : rows.length - 1];
      const firstCell = targetRow ? getRowCells(targetRow)[0] : undefined;
      firstCell?.focus();
    });
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (document.querySelector('[role="dialog"]')) return;

    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !saving) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
      return;
    }

    if (e.key === "Insert" && !e.defaultPrevented) {
      e.preventDefault();
      appendAndFocusNewRow();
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

    if (e.key === "Delete" && (e.ctrlKey || e.metaKey)) {
      const delBtn = tr.querySelector<HTMLButtonElement>('button[title*="chirish"]');
      if (delBtn) {
        e.preventDefault();
        const siblingTr = (tr.nextElementSibling ?? tr.previousElementSibling) as HTMLElement | null;
        delBtn.click();
        requestAnimationFrame(() => {
          if (siblingTr && formRef.current?.contains(siblingTr)) {
            getRowCells(siblingTr)[0]?.focus();
          }
        });
      }
      return;
    }

    if (e.key === "F2" && target instanceof HTMLInputElement) {
      e.preventDefault();
      target.select();
      return;
    }

    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.defaultPrevented &&
      (target.tagName === "INPUT" || target.tagName === "SELECT") &&
      target.getAttribute("aria-expanded") !== "true"
    ) {
      e.preventDefault();
      const cells = getRowCells(tr);
      const curIdx = cells.indexOf(target);
      if (curIdx >= 0 && curIdx + 1 < cells.length) {
        cells[curIdx + 1].focus();
        return;
      }
      const nextTr = tr.nextElementSibling as HTMLElement | null;
      if (nextTr) {
        getRowCells(nextTr)[0]?.focus();
      } else {
        appendAndFocusNewRow();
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
      ref={formRef}
      onSubmit={onSubmit}
      onKeyDown={handleGridKeyDown}
      className="surface-card flex flex-col"
    >
      {/* Zone 1: Sticky 1C Action Toolbar (Primary Action on Far Left) & Metadata Strip */}
      <div className="sticky top-0 z-10 bg-white border-b border-[#CBD5E1]">
        <div className="px-3 py-1.5 bg-[#F8FAFC] border-b border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="submit"
              disabled={saving}
              title="Hujjatni saqlash va yopish (Ctrl+Enter)"
              className="excel-btn-primary text-[12.5px] font-semibold px-3"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {saving
                  ? "Saqlanmoqda..."
                  : `Saqlash (${readyCount || rowCount} ta qator)`}
              </span>
            </button>
            <span className="h-5 w-px bg-[#CBD5E1] mx-0.5 hidden sm:inline-block" aria-hidden="true" />
            <button
              type="button"
              onClick={() => appendAndFocusNewRow()}
              title="Yangi qator qo'shish (Insert)"
              className="excel-btn-secondary text-[12px]"
            >
              <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Qator</span>
            </button>
            <button
              type="button"
              onClick={() => onAddRow(5)}
              className="excel-btn-secondary text-[12px]"
            >
              <span>+5 qator</span>
            </button>
            <button
              type="button"
              onClick={onClear}
              className="excel-btn-secondary text-[12px]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tozalash</span>
            </button>
            {subHeader}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="text-right">
              <h2 className="font-bold text-[13px] text-slate-900 leading-tight">{title}</h2>
              {subtitle && <p className="text-[11px] text-slate-600 leading-tight">{subtitle}</p>}
            </div>
            {onBackToList && (
              <button
                type="button"
                onClick={onBackToList}
                title="Ro'yxatga qaytish (Esc)"
                className="excel-btn-secondary text-[12px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ro&apos;yxatga</span>
              </button>
            )}
          </div>
        </div>

        {/* Optional 1C-style Document Header */}
        {docHeader}
      </div>

      {error && (
        <div role="alert" className="mx-3 my-2 rounded-[3px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-1.5 text-[12px] font-medium">
          {error}
        </div>
      )}

      {/* Zone 2: Scrollable Spreadsheet Grid */}
      <div className="overflow-auto max-h-[62vh] min-h-[240px]">
        <table className="w-full border-collapse excel-entry-table">{children}</table>
      </div>

      {/* Zone 3: Sticky Bottom Status & Totals Footer */}
      <div className="sticky bottom-0 z-[5] px-3 py-1.5 bg-[#F8FAFC] border-t border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-600">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <strong>Tezkor tugmalar:</strong>
          <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">Enter</kbd>/<kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">Tab</kbd> katak
          · <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">↑↓</kbd> qator
          · <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">Insert</kbd> +qator
          · <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">F2</kbd> tahrir
          · <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">F4</kbd> katalog
          · <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">Ctrl+Del</kbd> o&apos;chirish
          · <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">Ctrl+D</kbd> nusxa
          · <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">Ctrl+Enter</kbd> saqlash
          {onBackToList && (
            <>
              {" "}· <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded-[3px]">Esc</kbd> ro&apos;yxatga
            </>
          )}
        </span>
        <span className="tabular-nums font-medium">
          Jami qator: <strong>{rowCount}</strong> · To&apos;ldirilgan: <strong className="text-[#107C41]">{readyCount}</strong>
        </span>
      </div>
    </form>
  );
}
