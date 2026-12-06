import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

interface CancelModalProps {
  open: boolean;
  title: string;
  loading?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

export function CancelModal({
  open,
  title,
  loading,
  error,
  onClose,
  onConfirm,
}: CancelModalProps) {
  const [reason, setReason] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setReason("");
    requestAnimationFrame(() => textareaRef.current?.focus());

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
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
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) return;
    onConfirm(reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-modal-title"
    >
      <div ref={dialogRef} className="bg-white border border-[#D1D5DB] w-full max-w-md">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#F3F4F6] border-b border-[#D1D5DB]">
          <h2 id="cancel-modal-title" className="font-semibold text-gray-900 text-[14px]">
            Yozuvni bekor qilish (Revert)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="min-w-[28px] min-h-[28px] flex items-center justify-center text-gray-600 hover:text-gray-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          <p className="text-[13px] text-gray-700">
            <strong>{title}</strong> yozuvi bazadan o&apos;chirilmaydi, balki{" "}
            <span className="text-[#B91C1C] font-medium">Bekor qilingan</span> holatga
            o&apos;tkaziladi va ombor/moliyaviy qoldiqlar avtomatik orqaga qaytariladi.
          </p>
          <div>
            <label htmlFor="cancel-reason-input" className="block text-[12px] font-semibold mb-1">
              Bekor qilish sababi (majburiy):
            </label>
            <textarea
              ref={textareaRef}
              id="cancel-reason-input"
              name="cancel_reason"
              rows={3}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Masalan: Miqdor xato kiritilgan yoki dublikat nakladnoy..."
              className="excel-input w-full"
            />
          </div>
          {error && (
            <div className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-2.5 py-1.5 text-[12px]">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-[#D1D5DB]">
            <button type="button" onClick={onClose} className="excel-btn-secondary">
              Yopish
            </button>
            <button
              type="submit"
              disabled={loading || reason.trim().length < 3}
              className="bg-[#B91C1C] hover:bg-red-800 text-white font-medium px-3 py-1.5 text-[13px] border border-red-900 disabled:opacity-50"
            >
              {loading ? "Bajarilmoqda..." : "Bekor qilishni tasdiqlash"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
