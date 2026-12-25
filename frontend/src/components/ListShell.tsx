import React, { useEffect, useRef } from "react";
import { X } from "lucide-react";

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

/** Focus the primary form field inside a modal body without ever hitting the header close button. */
export function focusFirstFormField(container: HTMLElement | null, fallbackToButton = false) {
  if (!container) return;
  const el =
    container.querySelector<HTMLElement>("[data-autofocus]") ??
    container.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled])") ??
    container.querySelector<HTMLElement>("textarea:not([disabled]), select:not([disabled])") ??
    (fallbackToButton ? container.querySelector<HTMLElement>("button:not([disabled])") : null);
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
  if (!container.contains(document.activeElement)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
    return;
  }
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
