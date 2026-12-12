import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Download, FileText, FolderOpen, Plus, RotateCcw, Search } from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { PaginationBar } from "../components/PaginationBar";
import { SortableTh } from "../components/SortableTh";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, paymentMethodLabel, shiftDateISO, todayISO } from "../utils/format";
import type { WorkerPayrollResponse } from "../types";

export function PayrollPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [search, setSearch] = useState("");
  const [ordering, setOrdering] = useState("");
  const [page, setPage] = useState(1);
  const [cancelTarget, setCancelTarget] = useState<{ id: number; name: string } | null>(null);
  const [cancelError, setCancelError] = useState("");

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const today = todayISO();
  const yesterday = shiftDateISO(today, -1);
  const monthStart = `${today.slice(0, 7)}-01`;

  const handleSort = (next: string) => {
    setPage(1);
    setOrdering(next);
  };

  const applyRange = (from: string, to: string) => {
    setPage(1);
    setDateFrom(from);
    setDateTo(to);
  };

  const resetFilters = () => {
    setPage(1);
    setDateFrom("");
    setDateTo("");
    setPaymentMethod("");
    setSearch("");
    setShowCancelled(false);
  };

  const hasFilters = Boolean(dateFrom || dateTo || paymentMethod || search || showCancelled);

  const { data, isLoading } = useQuery<WorkerPayrollResponse>({
    queryKey: [
      "worker-payroll",
      selectedProjectId,
      dateFrom,
      dateTo,
      paymentMethod,
      showCancelled,
      search,
      ordering,
      page,
    ],
    queryFn: async () =>
      (
        await apiClient.get("/finance/payroll/", {
          params: {
            page,
            project: selectedProjectId || undefined,
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
            payment_method: paymentMethod || undefined,
            search: search.trim() || undefined,
            ordering: ordering || undefined,
            is_cancelled: showCancelled ? undefined : "false",
          },
        })
      ).data,
  });

  const cancelMut = useMutation({
    mutationFn: async ({ id, reason }: { id: number; reason: string }) =>
      apiClient.post(`/finance/payroll/${id}/cancel/`, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Ishchilar haqi yozuvi bekor qilindi.");
      setCancelTarget(null);
      setCancelError("");
      queryClient.invalidateQueries();
    },
    onError: (err) => setCancelError(extractErrorMessage(err)),
  });

  const rows = data?.results ?? [];
  const active = rows.filter((r) => !r.is_cancelled);
  const pageAccrued = active.reduce((a, b) => a + Number(b.accrued_amount_uzs), 0);
  const pagePaid = active.reduce((a, b) => a + Number(b.paid_amount_uzs), 0);
  const pageDebt = pageAccrued - pagePaid;

  const summaryAccrued = data?.totals ? Number(data.totals.accrued_uzs) : pageAccrued;
  const summaryPaid = data?.totals ? Number(data.totals.paid_uzs) : pagePaid;
  const summaryDebt = data?.totals ? Number(data.totals.debt_uzs) : pageDebt;
  const summaryCash = data?.totals ? Number(data.totals.cash_paid_uzs) : 0;
  const summaryBank = data?.totals ? Number(data.totals.bank_paid_uzs) : 0;
  const summaryCount = data?.totals ? data.totals.active_count : active.length;

  const isAllDates = !dateFrom && !dateTo;
  const isTodayRange = dateFrom === today && dateTo === today;
  const isYesterdayRange = dateFrom === yesterday && dateTo === yesterday;
  const isMonthRange = dateFrom === monthStart && dateTo === today;

  return (
    <div className="space-y-3">
      {/* Header + Quick Date Filter Toolbar */}
      <div className="surface-card p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[16px] font-bold text-gray-900">Ishchilar haqi va brigada hisob-kitobi</h1>
            <p className="text-[11.5px] text-slate-600">
              Hisoblangan, berilgan pullar va brigadalar kesimidagi umumiy balans hamda filtrlar
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["Barchasi", isAllDates, () => applyRange("", "")],
                ["Bugun", isTodayRange, () => applyRange(today, today)],
                ["Kecha", isYesterdayRange, () => applyRange(yesterday, yesterday)],
                ["Shu oy", isMonthRange, () => applyRange(monthStart, today)],
              ] as [string, boolean, () => void][]
            ).map(([label, activeBtn, handler]) => (
              <button
                key={label}
                type="button"
                onClick={handler}
                className={activeBtn ? "excel-btn-primary px-2.5" : "excel-btn-secondary px-2.5"}
              >
                {label}
              </button>
            ))}
            {canWrite && (
              <button
                type="button"
                onClick={() => navigate("/operator-desk?tab=payroll&mode=form")}
                className="excel-btn-primary"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Yangi yozuv</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                downloadReport(
                  "excel",
                  {
                    report: "payroll",
                    project: selectedProjectId,
                    date_from: dateFrom || undefined,
                    date_to: dateTo || undefined,
                    payment_method: paymentMethod || undefined,
                    search: search || undefined,
                  },
                  "ishchilar_haqi.xlsx"
                )
              }
              className="excel-btn-secondary"
            >
              <Download className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadReport(
                  "pdf",
                  {
                    report: "payroll",
                    project: selectedProjectId,
                    date_from: dateFrom || undefined,
                    date_to: dateTo || undefined,
                    payment_method: paymentMethod || undefined,
                    search: search || undefined,
                  },
                  "ishchilar_haqi.pdf"
                )
              }
              className="excel-btn-secondary"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        {/* Search + Date Range + Payment Method Filters */}
        <div className="pt-2 border-t border-[#E5E7EB] flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              id="payroll-search"
              name="search"
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              aria-label="Ishchi, brigada yoki ish bo'yicha qidirish"
              placeholder="Ishchi, brigada, izoh qidirish..."
              className="excel-input text-[12px] pl-8 py-1 bg-white w-full"
            />
          </div>
          <div className="flex items-center gap-1">
            <label htmlFor="payroll-date-from" className="text-[11.5px] text-slate-600">
              Dan:
            </label>
            <input
              id="payroll-date-from"
              name="date_from"
              type="date"
              value={dateFrom}
              onChange={(e) => applyRange(e.target.value, dateTo)}
              aria-label="Boshlanish sanasi"
              className="excel-input text-[12px] py-1"
            />
          </div>
          <div className="flex items-center gap-1">
            <label htmlFor="payroll-date-to" className="text-[11.5px] text-slate-600">
              Gacha:
            </label>
            <input
              id="payroll-date-to"
              name="date_to"
              type="date"
              value={dateTo}
              onChange={(e) => applyRange(dateFrom, e.target.value)}
              aria-label="Tugash sanasi"
              className="excel-input text-[12px] py-1"
            />
          </div>
          <select
            id="payroll-payment-method"
            name="payment_method"
            aria-label="To'lov turi bo'yicha filtr"
            value={paymentMethod}
            onChange={(e) => {
              setPage(1);
              setPaymentMethod(e.target.value);
            }}
            className="excel-input text-[12px] py-1 bg-white"
          >
            <option value="">To&apos;lov turi: Barchasi</option>
            <option value="CASH">Naqd pul</option>
            <option value="BANK_TRANSFER">Shotdan</option>
          </select>
          <label htmlFor="payroll-show-cancelled" className="inline-flex items-center gap-1.5 text-[12px]">
            <input
              id="payroll-show-cancelled"
              name="show_cancelled"
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => {
                setPage(1);
                setShowCancelled(e.target.checked);
              }}
            />
            <span>Bekor qilinganlar</span>
          </label>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="excel-btn-secondary py-1 text-[12px]"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tozalash</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 Compact Summary Cards (matching DailyExpensesPage style) */}
      <div className="surface-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0]">
        <div className="p-3">
          <div className="text-[11.5px] font-medium text-slate-600">Jami hisoblangan (UZS)</div>
          <div className="text-[17px] font-bold tabular-nums text-slate-900 mt-0.5">
            {formatMoney(summaryAccrued)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Faol yozuvlar: {summaryCount} ta
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11.5px] font-medium text-slate-600">Berilgan pul (UZS)</div>
          <div className="text-[17px] font-bold tabular-nums text-[#15803D] mt-0.5">
            {formatMoney(summaryPaid)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Naqd + Shotdan to&apos;langan
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11.5px] font-medium text-slate-600">Ishchilarga qarz (UZS)</div>
          <div className={`text-[17px] font-bold tabular-nums mt-0.5 ${summaryDebt > 0 ? "text-[#B91C1C]" : "text-slate-800"}`}>
            {formatMoney(summaryDebt)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {summaryDebt > 0 ? "To'lanishi kerak qoldiq" : "Qarzdorlik yo'q"}
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11.5px] font-medium text-slate-600">To&apos;lov usuli kesimi (UZS)</div>
          <div className="mt-1 space-y-0.5 text-[12px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Naqd:</span>
              <span className="font-semibold text-slate-900">{formatMoney(summaryCash)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">Shotdan:</span>
              <span className="font-semibold text-slate-900">{formatMoney(summaryBank)}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="border border-[#D1D5DB] overflow-x-auto">
        <table className="excel-table">
          <thead>
            <tr>
              <th>№</th>
              <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
              <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
              <SortableTh label="Ishchi / Brigada" field="worker_or_brigade_name" ordering={ordering} onSort={handleSort} />
              <th>Bajarilgan ish</th>
              <th>To&apos;lov turi</th>
              <SortableTh label="Hisoblangan (UZS)" field="accrued_amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
              <SortableTh label="Berilgan pul (UZS)" field="paid_amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
              <th className="text-right">Qarz (UZS)</th>
              <th>Holati</th>
              {canWrite && <th>Amal</th>}
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={canWrite ? 11 : 10} className="text-center py-6 text-gray-500">
                  Yuklanmoqda...
                </td>
              </tr>
            )}
            {!isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={canWrite ? 11 : 10} className="text-center py-6 text-gray-500">
                  Ma&apos;lumot topilmadi
                </td>
              </tr>
            )}
            {rows.map((r, idx) => (
              <tr
                key={r.id}
                onDoubleClick={() => navigate(`/operator-desk?tab=payroll&doc=${r.id}`)}
                className={`cursor-pointer ${r.is_cancelled ? "opacity-55 line-through bg-red-50/40" : ""}`}
              >
                <td className="excel-row-num">{(page - 1) * 50 + idx + 1}</td>
                <td className="tabular-nums">{r.date}</td>
                <td>{r.project_name}</td>
                <td className="font-medium">{r.worker_or_brigade_name}</td>
                <td>{r.work_description || "-"}</td>
                <td>{paymentMethodLabel(r.payment_method)}</td>
                <td className="num-cell">{formatMoney(r.accrued_amount_uzs)}</td>
                <td className="num-cell font-semibold text-[#15803D]">{formatMoney(r.paid_amount_uzs)}</td>
                <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(r.debt_uzs)}</td>
                <td>{r.is_cancelled ? "Bekor" : "Faol"}</td>
                {canWrite && (
                  <td className="whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => navigate(`/operator-desk?tab=payroll&doc=${r.id}`)}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11px] font-semibold text-[#107C41] bg-emerald-50 hover:bg-emerald-100 rounded"
                      >
                        <FolderOpen className="w-3 h-3" aria-hidden="true" />
                        <span>Ochish</span>
                      </button>
                      {!r.is_cancelled && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError("");
                            setCancelTarget({ id: r.id, name: r.worker_or_brigade_name });
                          }}
                          className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                        >
                          <Ban className="w-3 h-3" aria-hidden="true" />
                          <span>Bekor</span>
                        </button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>SAHIFA JAMI (faol):</td>
              <td className="num-cell">{formatMoney(pageAccrued)}</td>
              <td className="num-cell text-[#15803D]">{formatMoney(pagePaid)}</td>
              <td className="num-cell text-[#B91C1C]">{formatMoney(pageDebt)}</td>
              <td colSpan={canWrite ? 2 : 1} />
            </tr>
          </tfoot>
        </table>
        <PaginationBar page={page} totalCount={data?.count ?? 0} onPageChange={setPage} />
      </div>

      <CancelModal
        open={Boolean(cancelTarget)}
        title={cancelTarget ? `Ishchi haqi #${cancelTarget.id} (${cancelTarget.name})` : ""}
        loading={cancelMut.isPending}
        error={cancelError}
        onClose={() => setCancelTarget(null)}
        onConfirm={(reason) => {
          if (cancelTarget) cancelMut.mutate({ id: cancelTarget.id, reason });
        }}
      />
    </div>
  );
}
