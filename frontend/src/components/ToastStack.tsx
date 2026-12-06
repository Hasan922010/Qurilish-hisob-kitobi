import { X } from "lucide-react";
import { useUIStore } from "../store/useUIStore";

export function ToastStack() {
  const toasts = useUIStore((s) => s.toasts);
  const removeToast = useUIStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-md"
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
            className={`flex items-start justify-between gap-3 border px-3 py-2 text-[12px] shadow-sm ${tone}`}
          >
            <span>{t.text}</span>
            <button
              type="button"
              onClick={() => removeToast(t.id)}
              aria-label="Yopish"
              className="opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
