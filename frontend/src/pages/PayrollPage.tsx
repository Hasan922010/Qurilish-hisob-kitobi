import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, FolderOpen, Plus, Search } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { PaginationBar } from "../components/PaginationBar";
import { SortableTh } from "../components/SortableTh";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, paymentMethodLabel } from "../utils/format";
import type { Paginated, WorkerPayroll } from "../types";

export function PayrollPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);
  const [showCancelled, setShowCancelled] = useState(false);
  const [search, setSearch] = useState("");
  const [ordering, setOrdering] = useState("");
  const [page, setPage] = useState(1);
  const [cancelTarget, setCancelTarget] = useState<{ id: number; name: string } | null>(null);
  const [cancelError, setCancelError] = useState("");

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";

  const handleSort = (next: string) => {
    setPage(1);
    setOrdering(next);
  };

  const { data, isLoading } = useQuery<Paginated<WorkerPayroll>>({
    queryKey: ["worker-payroll", selectedProjectId, showCancelled, search, ordering, page],
    queryFn: async () =>
      (
        await apiClient.get("/finance/payroll/", {
          params: {
            page,
            project: selectedProjectId || undefined,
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
  const totAccrued = active.reduce((a, b) => a + Number(b.accrued_amount_uzs), 0);
  const totPaid = active.reduce((a, b) => a + Number(b.paid_amount_uzs), 0);
  const totDebt = totAccrued - totPaid;

  return (
    <div className="space-y-3">
      <div className="border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[16px] font-bold text-gray-900">Ishchilar haqi va brigada hisob-kitobi</h1>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              id="payroll-search"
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
          {canWrite && (
            <button
              type="button"
              onClick={() => navigate("/operator-desk?tab=payroll&mode=form")}
              className="excel-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yangi yozuv</span>
            </button>
          )}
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
              <th>Amal</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={11} className="text-center py-6 text-gray-500">
                  Yuklanmoqda...
                </td>
              </tr>
            )}
            {!isLoading && rows.length === 0 && (
              <tr>
                <td colSpan={11} className="text-center py-6 text-gray-500">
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
                    {canWrite && !r.is_cancelled && (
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
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>JAMI (faol):</td>
              <td className="num-cell">{formatMoney(totAccrued)}</td>
              <td className="num-cell text-[#15803D]">{formatMoney(totPaid)}</td>
              <td className="num-cell text-[#B91C1C]">{formatMoney(totDebt)}</td>
              <td colSpan={2} />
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
