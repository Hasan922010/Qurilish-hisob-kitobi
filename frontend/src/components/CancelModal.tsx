import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { trapFocusOnTab } from "./ListShell";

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
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setReason("");
    const raf = requestAnimationFrame(() => textareaRef.current?.focus());

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!loadingRef.current) onCloseRef.current();
        return;
      }
      trapFocusOnTab(dialogRef.current, e);
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocusRef.current?.isConnected) previousFocusRef.current.focus();
    };
  }, [open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || reason.trim().length < 3) return;
    onConfirm(reason.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-modal-title"
      onMouseDown={(e) => {
        if (!loading && e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="bg-white border border-[#D1D5DB] w-full max-w-md">
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#F3F4F6] border-b border-[#D1D5DB]">
          <h2 id="cancel-modal-title" className="font-semibold text-gray-900 text-[14px]">
            Yozuvni bekor qilish (Revert)
          </h2>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Yopish"
            className="min-w-[28px] min-h-[28px] flex items-center justify-center text-gray-600 hover:text-gray-900 disabled:opacity-50"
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
              Bekor qilish sababi (majburiy, kamida 3 ta belgi):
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
            <div role="alert" className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-2.5 py-1.5 text-[12px]">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-[#D1D5DB]">
            <button type="button" disabled={loading} onClick={onClose} className="excel-btn-secondary">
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
