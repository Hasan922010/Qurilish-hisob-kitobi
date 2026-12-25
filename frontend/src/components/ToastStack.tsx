import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useUIStore } from "../store/useUIStore";

export function ToastStack() {
  const toasts = useUIStore((s) => s.toasts);
  const removeToast = useUIStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  const content = (
    <div
      className="fixed bottom-4 left-4 sm:left-auto right-4 z-[10000] flex flex-col gap-2 max-w-md pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const tone =
          t.type === "error"
            ? "border-[#B91C1C] bg-red-50 text-[#B91C1C]"
            : t.type === "warning"
            ? "border-amber-600 bg-amber-50 text-amber-900"
            : t.type === "success"
            ? "border-[#107C41] bg-emerald-50 text-[#0B5C2F]"
            : "border-[#D1D5DB] bg-white text-gray-800";
        return (
          <div
            key={t.id}
            role={t.type === "error" ? "alert" : "status"}
            className={`pointer-events-auto flex items-start justify-between gap-3 border px-3 py-2 text-[12px] shadow-md rounded-[4px] ${tone}`}
          >
            <span>{t.text}</span>
            <button
              type="button"
              onClick={() => removeToast(t.id)}
              aria-label="Yopish"
              className="min-w-[28px] min-h-[28px] -my-1 -mr-1 flex items-center justify-center rounded opacity-70 hover:opacity-100 hover:bg-black/5 shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );

  return typeof document !== "undefined" ? createPortal(content, document.body) : content;
}
