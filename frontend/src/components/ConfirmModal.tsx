import { FormaModal } from "./ListShell";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Tasdiqlash",
  danger = true,
  loading = false,
  onClose,
  onConfirm,
}: ConfirmModalProps) {
  return (
    <FormaModal open={open} title={title} onClose={loading ? () => {} : onClose} maxWidthClass="max-w-sm">
      <div className="space-y-4">
        <p className="text-[13px] text-slate-700">{message}</p>
        <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
          <button type="button" disabled={loading} onClick={onClose} className="excel-btn-secondary">
            Bekor qilish
          </button>
          <button
            type="button"
            disabled={loading}
            data-autofocus="true"
            onClick={onConfirm}
            className={
              danger
                ? "inline-flex items-center gap-1.5 rounded-[3px] bg-[#B91C1C] hover:bg-[#991B1B] text-white font-medium px-3 py-1 min-h-[28px] text-[12.5px] border border-red-900 disabled:opacity-50"
                : "excel-btn-primary"
            }
          >
            {loading ? "Bajarilmoqda..." : confirmLabel}
          </button>
        </div>
      </div>
    </FormaModal>
  );
}
