import { ChevronLeft, ChevronRight } from "lucide-react";

interface PaginationBarProps {
  page: number;
  pageSize?: number;
  totalCount: number;
  onPageChange: (nextPage: number) => void;
}

export function PaginationBar({
  page,
  pageSize = 50,
  totalCount,
  onPageChange,
}: PaginationBarProps) {
  if (totalCount <= pageSize) return null;

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalCount);

  return (
    <div className="px-3.5 py-2 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2 text-[12px]">
      <span className="text-slate-600 tabular-nums">
        {start}–{end} / <strong>{totalCount}</strong> ta yozuv
      </span>
      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="excel-btn-secondary px-2 py-1 text-[12px]"
          aria-label="Oldingi sahifa"
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Oldingi</span>
        </button>
        <span className="px-1.5 font-semibold text-slate-700 tabular-nums">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="excel-btn-secondary px-2 py-1 text-[12px]"
          aria-label="Keyingi sahifa"
        >
          <span>Keyingi</span>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
