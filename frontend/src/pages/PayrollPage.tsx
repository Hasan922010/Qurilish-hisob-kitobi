import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Banknote, Download, FileText, FolderOpen, Pencil, Plus, RotateCcw, Search, Trash2, Users, X } from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { BrigadePayDebtModal, type BrigadePayTarget } from "../components/BrigadePayDebtModal";
import { CancelModal } from "../components/CancelModal";
import { CatalogSelect, QuickCatalogModal } from "../components/CatalogSelect";
import { DatePeriodPicker } from "../components/DatePeriodPicker";
import { useInsertHotkey } from "../components/ListShell";
import { PaginationBar } from "../components/PaginationBar";
import { SortableTh } from "../components/SortableTh";
import { NumericInput } from "../components/NumericInput";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { buildPeriod, periodFileSuffix, type PeriodValue } from "../utils/dateRange";
import { formatMoney, paymentMethodLabel } from "../utils/format";
import type { Brigade, ConstructionProject, Paginated, WorkerPayrollResponse } from "../types";

export function PayrollPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);
  const [brigadeId, setBrigadeId] = useState(() => searchParams.get("brigade") || "");
  const [period, setPeriod] = useState<PeriodValue>(() => buildPeriod("all"));
  const dateFrom = period.dateFrom;
  const dateTo = period.dateTo;
  const [paymentMethod, setPaymentMethod] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [search, setSearch] = useState(() => searchParams.get("search") || "");
  const [ordering, setOrdering] = useState("");
  const [page, setPage] = useState(1);
  const [cancelTarget, setCancelTarget] = useState<{ id: number; name: string } | null>(null);
  const [cancelError, setCancelError] = useState("");
  const [createBrigadeOpen, setCreateBrigadeOpen] = useState(false);
  const [editingBrigade, setEditingBrigade] = useState<Brigade | null>(null);
  const [brigadeEditErr, setBrigadeEditErr] = useState("");
  const [payTarget, setPayTarget] = useState<BrigadePayTarget | null>(null);

  useEffect(() => {
    const qBr = searchParams.get("brigade") || "";
    const qSearch = searchParams.get("search") || "";
    if (qBr) setBrigadeId(qBr);
    if (qSearch) setSearch(qSearch);
  }, [searchParams]);

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const isSuperAdmin = user?.role === "SUPERADMIN";
  useInsertHotkey(() => navigate("/operator-desk?tab=payroll&mode=form"), canWrite);

  const handleSort = (next: string) => {
    setPage(1);
    setOrdering(next);
  };

  const selectBrigade = (nextId: string) => {
    setPage(1);
    setBrigadeId(nextId);
    const next = new URLSearchParams(searchParams);
    if (nextId) next.set("brigade", nextId);
    else next.delete("brigade");
    next.delete("search");
    setSearchParams(next, { replace: true });
  };

  const resetFilters = () => {
    setPage(1);
    setBrigadeId("");
    setPeriod(buildPeriod("all"));
    setPaymentMethod("");
    setSearch("");
    setShowCancelled(false);
    setSearchParams({}, { replace: true });
  };

  const payrollExportParams = {
    report: "payroll",
    project: selectedProjectId,
    brigade: brigadeId || undefined,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    payment_method: paymentMethod || undefined,
    search: search || undefined,
  };
  const payrollSuffix = periodFileSuffix(period);

  const hasFilters = Boolean(brigadeId || dateFrom || dateTo || paymentMethod || search || showCancelled);

  const { data: brigades = [] } = useQuery<Brigade[]>({
    queryKey: ["brigades", selectedProjectId],
    queryFn: async () =>
      (await apiClient.get("/finance/brigades/", { params: { project: selectedProjectId || undefined } })).data,
  });
  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
    enabled: Boolean(editingBrigade),
  });
  const projects = projectsData?.results ?? [];

  const { data, isLoading } = useQuery<WorkerPayrollResponse>({
    queryKey: [
      "worker-payroll",
      selectedProjectId,
      brigadeId,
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
            brigade: brigadeId || undefined,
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

  const updateBrigadeMut = useMutation({
    mutationFn: async (b: Brigade) =>
      apiClient.patch(`/finance/brigades/${b.id}/`, {
        project: b.project ?? null,
        name: b.name.trim(),
        specialty: b.specialty.trim(),
        leader_name: b.leader_name.trim(),
        phone: b.phone.trim(),
      }),
    onSuccess: () => {
      setBrigadeEditErr("");
      setEditingBrigade(null);
      queryClient.invalidateQueries();
      addToast("success", "Brigada ma'lumotlari yangilandi!");
    },
    onError: (err) => setBrigadeEditErr(extractErrorMessage(err)),
  });

  const deleteBrigadeMut = useMutation({
    mutationFn: async (id: number) => apiClient.delete(`/finance/brigades/${id}/`),
    onSuccess: () => {
      if (brigadeId) selectBrigade("");
      queryClient.invalidateQueries();
      addToast("warning", "Brigada ro'yxatdan o'chirildi.");
    },
    onError: (err) => addToast("error", extractErrorMessage(err)),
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
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={() => setCreateBrigadeOpen(true)}
                  className="excel-btn-secondary"
                >
                  <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                  <span>Yangi brigada</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/operator-desk?tab=payroll&mode=form")}
                  className="excel-btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Yangi yozuv</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => downloadReport("excel", payrollExportParams, `ishchilar_haqi_${payrollSuffix}.xlsx`)}
              className="excel-btn-secondary"
            >
              <Download className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => downloadReport("pdf", payrollExportParams, `ishchilar_haqi_${payrollSuffix}.pdf`)}
              className="excel-btn-secondary"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        {/* Search + Brigade + Date Range + Payment Method Filters */}
        <div className="pt-2 border-t border-[#E5E7EB] flex flex-wrap items-center gap-2">
          <div className="w-[220px]">
            <CatalogSelect
              kind="brigade"
              id="payroll-brigade-filter"
              ariaLabel="Brigada filtri"
              variant="form"
              value={brigadeId}
              onChange={(v) => selectBrigade(v)}
              emptyLabel="Barcha brigadalar"
              searchPlaceholder="Brigada tanlash..."
              options={brigades.map((b) => ({
                value: String(b.id),
                label: b.specialty ? `${b.name} (${b.specialty})` : b.name,
                keywords: `${b.leader_name} ${b.phone}`,
              }))}
            />
          </div>
          <div className="relative flex-1 min-w-[180px]">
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
          <DatePeriodPicker
            value={period}
            onChange={(next) => {
              setPage(1);
              setPeriod(next);
            }}
            onExportExcel={() => downloadReport("excel", payrollExportParams, `ishchilar_haqi_${payrollSuffix}.xlsx`)}
            onExportPdf={() => downloadReport("pdf", payrollExportParams, `ishchilar_haqi_${payrollSuffix}.pdf`)}
          />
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

      {/* Per-Brigade Summary Cards */}
      {(data?.by_brigade?.length ?? 0) > 0 && (
        <section className="surface-card">
          <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-[13px] text-slate-900">
              Brigadalar kesimidagi hisob-kitob ({data?.by_brigade?.length ?? 0} ta)
            </h2>
            {brigadeId && (
              <button
                type="button"
                onClick={() => selectBrigade("")}
                className="text-[11.5px] font-semibold text-[#107C41] hover:underline"
              >
                Barchasini ko&apos;rsatish
              </button>
            )}
          </div>
          <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(data?.by_brigade ?? []).map((b, idx) => {
              const isSelected =
                (b.brigade_id !== null && brigadeId === String(b.brigade_id)) ||
                (b.brigade_id === null && search === b.name);
              const debt = Number(b.debt_uzs);
              const brigadeObj = b.brigade_id !== null ? brigades.find((x) => x.id === b.brigade_id) : undefined;
              return (
                <div
                  key={`${b.brigade_id ?? "legacy"}-${idx}`}
                  className={`rounded-[6px] border p-2.5 transition-colors flex flex-col justify-between gap-2 ${
                    isSelected
                      ? "border-[#107C41] bg-[#ECFDF5]/60 ring-1 ring-[#107C41]"
                      : "border-[#E2E8F0] bg-white hover:border-[#107C41]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (b.brigade_id !== null) {
                          selectBrigade(brigadeId === String(b.brigade_id) ? "" : String(b.brigade_id));
                        } else {
                          setPage(1);
                          setBrigadeId("");
                          setSearch(search === b.name ? "" : b.name);
                        }
                      }}
                      className="text-left flex items-center gap-2 min-w-0 flex-1"
                    >
                      <span className="w-7 h-7 rounded-[5px] bg-[#ECFDF5] text-[#107C41] flex items-center justify-center shrink-0">
                        <Users className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-[13px] text-slate-900 truncate">{b.name}</div>
                        <div className="text-[11px] text-slate-600 truncate">
                          {b.project_name ? `${b.project_name} · ` : ""}
                          {b.specialty ? `${b.specialty} · ` : ""}
                          {b.entries_count} ta yozuv
                        </div>
                      </div>
                    </button>
                    {canWrite && brigadeObj && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`${b.name} ni tahrirlash`}
                          onClick={() => {
                            setBrigadeEditErr("");
                            setEditingBrigade(brigadeObj);
                          }}
                          className="p-1 rounded border border-[#CBD5E1] bg-white text-slate-600 hover:bg-slate-100"
                          title="Nomini o'zgartirish"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                        </button>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            aria-label={`${b.name} ni o'chirish`}
                            onClick={() => {
                              if (window.confirm(`"${b.name}" brigadasini o'chirasizmi?`)) {
                                deleteBrigadeMut.mutate(brigadeObj.id);
                              }
                            }}
                            className="p-1 rounded border border-red-200 bg-white text-[#B91C1C] hover:bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="pt-1.5 border-t border-[#E2E8F0] grid grid-cols-3 gap-1 text-[11px] tabular-nums">
                    <div>
                      <div className="text-slate-500">Hisob</div>
                      <div className="font-semibold text-slate-900 truncate">{formatMoney(b.accrued_uzs)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Berilgan</div>
                      <div className="font-semibold text-[#15803D] truncate">{formatMoney(b.paid_uzs)}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Qarz</div>
                      <div className={`font-semibold truncate ${debt > 0 ? "text-[#B91C1C]" : "text-slate-600"}`}>
                        {formatMoney(b.debt_uzs)}
                      </div>
                    </div>
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() =>
                        setPayTarget({
                          brigade_id: b.brigade_id,
                          project: b.project ?? selectedProjectId,
                          name: b.name,
                          debt_uzs: b.debt_uzs,
                        })
                      }
                      className={`w-full inline-flex items-center justify-center gap-1.5 min-h-[28px] px-2.5 py-1 rounded text-[11.5px] font-semibold transition-colors ${
                        debt > 0
                          ? "bg-[#107C41] text-white hover:bg-[#0B5C2F]"
                          : "border border-[#CBD5E1] bg-[#F8FAFC] text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Banknote className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Qarzni to&apos;lash</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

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
                onDoubleClick={() =>
                  navigate(`/operator-desk?tab=payroll&${r.doc_group ? `doc_group=${r.doc_group}` : `doc=${r.id}`}`)
                }
                className={`cursor-pointer ${r.is_cancelled ? "opacity-55 line-through bg-red-50/40" : ""}`}
              >
                <td className="excel-row-num">{(page - 1) * 50 + idx + 1}</td>
                <td className="tabular-nums">
                  {r.date}
                  {r.doc_number && (
                    <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{r.doc_number}</div>
                  )}
                </td>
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
                        onClick={() =>
                          navigate(`/operator-desk?tab=payroll&${r.doc_group ? `doc_group=${r.doc_group}` : `doc=${r.id}`}`)
                        }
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

      {canWrite && (
        <QuickCatalogModal
          open={createBrigadeOpen}
          kind="brigade"
          onClose={() => setCreateBrigadeOpen(false)}
          onCreated={(item) => selectBrigade(String(item.id))}
        />
      )}

      {canWrite && (
        <BrigadePayDebtModal
          target={payTarget}
          brigades={brigades}
          onClose={() => setPayTarget(null)}
        />
      )}

      {editingBrigade && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setEditingBrigade(null);
          }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="edit-br-title" className="surface-card w-full max-w-md bg-white shadow-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-[#107C41] text-white flex items-center justify-between gap-2">
              <h2 id="edit-br-title" className="text-[14px] font-bold">Brigadani tahrirlash</h2>
              <button type="button" aria-label="Oynani yopish" onClick={() => setEditingBrigade(null)} className="p-1 rounded hover:bg-white/15">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setBrigadeEditErr("");
                updateBrigadeMut.mutate(editingBrigade);
              }}
              className="p-4 space-y-3"
            >
              {brigadeEditErr && (
                <div role="alert" className="px-3 py-2 rounded bg-red-50 border border-red-200 text-red-700 text-[12px]">
                  {brigadeEditErr}
                </div>
              )}
              <div>
                <label htmlFor="eb-project" className="block text-[12px] font-semibold text-slate-700 mb-1">Loyiha</label>
                <select
                  id="eb-project"
                  value={editingBrigade.project ? String(editingBrigade.project) : ""}
                  onChange={(e) =>
                    setEditingBrigade({
                      ...editingBrigade,
                      project: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  className="excel-input w-full bg-white"
                >
                  <option value="">Barcha loyihalar (Umumiy)</option>
                  {projects.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="eb-name" className="block text-[12px] font-semibold text-slate-700 mb-1">Brigada nomi *</label>
                <input
                  id="eb-name"
                  required
                  value={editingBrigade.name}
                  onChange={(e) => setEditingBrigade({ ...editingBrigade, name: e.target.value })}
                  className="excel-input w-full"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="eb-spec" className="block text-[12px] font-semibold text-slate-700 mb-1">Yo&apos;nalishi</label>
                  <input
                    id="eb-spec"
                    value={editingBrigade.specialty}
                    onChange={(e) => setEditingBrigade({ ...editingBrigade, specialty: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="eb-phone" className="block text-[12px] font-semibold text-slate-700 mb-1">Telefon</label>
                  <NumericInput
                    id="eb-phone"
                    mode="phone"
                    value={editingBrigade.phone}
                    onValueChange={(v) => setEditingBrigade({ ...editingBrigade, phone: v })}
                    className="excel-input w-full"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="eb-leader" className="block text-[12px] font-semibold text-slate-700 mb-1">Brigadir F.I.Sh</label>
                <input
                  id="eb-leader"
                  value={editingBrigade.leader_name}
                  onChange={(e) => setEditingBrigade({ ...editingBrigade, leader_name: e.target.value })}
                  className="excel-input w-full"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button type="button" onClick={() => setEditingBrigade(null)} className="excel-btn-secondary">Bekor qilish</button>
                <button type="submit" disabled={updateBrigadeMut.isPending} className="excel-btn-primary">
                  {updateBrigadeMut.isPending ? "Saqlanmoqda..." : "Saqlash"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
