import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Download, FileText, Plus, Search, Wallet } from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { DatePeriodPicker } from "../components/DatePeriodPicker";
import { useInsertHotkey } from "../components/ListShell";
import { PaginationBar } from "../components/PaginationBar";
import { SortableTh } from "../components/SortableTh";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { buildPeriod, periodFileSuffix, type PeriodValue } from "../utils/dateRange";
import { formatMoney, paymentMethodLabel } from "../utils/format";
import type {
  ApartmentAllowanceResponse,
  HousePurchasePayment,
  HousePurchaseResponse,
  Paginated,
} from "../types";

type HousingTab = "purchases" | "allowance";

export function HousingPage({ mode }: { mode?: HousingTab } = {}) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);

  const tab: HousingTab = mode ?? (searchParams.get("tab") === "allowance" ? "allowance" : "purchases");
  const setTab = (next: HousingTab) => {
    if (mode) {
      navigate(next === "allowance" ? "/rent" : "/houses");
      return;
    }
    setSearchParams(next === "allowance" ? { tab: "allowance" } : {});
  };

  const [search, setSearch] = useState("");
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [periodMonth, setPeriodMonth] = useState("");
  const [period, setPeriod] = useState<PeriodValue>(() => buildPeriod("all"));
  const [showCancelled, setShowCancelled] = useState(false);
  const [housesOrder, setHousesOrder] = useState("");
  const [paymentsOrder, setPaymentsOrder] = useState("");
  const [allowancesOrder, setAllowancesOrder] = useState("");
  const [pageState, setPageState] = useState({
    project: selectedProjectId,
    houses: 1,
    payments: 1,
    allowances: 1,
  });
  const housesPage = pageState.project === selectedProjectId ? pageState.houses : 1;
  const paymentsPage = pageState.project === selectedProjectId ? pageState.payments : 1;
  const allowancesPage = pageState.project === selectedProjectId ? pageState.allowances : 1;
  const setHousesPage = (next: number) =>
    setPageState((s) => ({ ...(s.project === selectedProjectId ? s : { project: selectedProjectId, houses: 1, payments: 1, allowances: 1 }), houses: next }));
  const setPaymentsPage = (next: number) =>
    setPageState((s) => ({ ...(s.project === selectedProjectId ? s : { project: selectedProjectId, houses: 1, payments: 1, allowances: 1 }), payments: next }));
  const setAllowancesPage = (next: number) =>
    setPageState((s) => ({ ...(s.project === selectedProjectId ? s : { project: selectedProjectId, houses: 1, payments: 1, allowances: 1 }), allowances: next }));
  const resetAllPages = () =>
    setPageState({ project: selectedProjectId, houses: 1, payments: 1, allowances: 1 });
  const [cancelTarget, setCancelTarget] = useState<{
    endpoint: string;
    label: string;
  } | null>(null);
  const [cancelErr, setCancelErr] = useState("");

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  useInsertHotkey(
    () => navigate(tab === "allowance" ? "/operator-desk?tab=rent&mode=form" : "/operator-desk?tab=houses&sub=house_purchase&mode=form"),
    canWrite
  );

  const { data: housesData, isLoading: loadingHouses, isError: housesError, refetch: refetchHouses } = useQuery<HousePurchaseResponse>({
    queryKey: ["house-purchases", selectedProjectId, period.dateFrom, period.dateTo, showCancelled, onlyDebt, search, housesOrder, housesPage],
    queryFn: async () => {
      const params: Record<string, string | number | boolean> = { page: housesPage };
      if (selectedProjectId) params.project = selectedProjectId;
      if (period.dateFrom) params.date_from = period.dateFrom;
      if (period.dateTo) params.date_to = period.dateTo;
      if (!showCancelled) params.is_cancelled = false;
      if (onlyDebt) params.only_debt = true;
      if (search.trim()) params.search = search.trim();
      if (housesOrder) params.ordering = housesOrder;
      return (await apiClient.get("/finance/house-purchases/", { params })).data;
    },
    enabled: tab === "purchases",
  });

  const { data: paymentsData, isLoading: loadingPayments, isError: paymentsError, refetch: refetchPayments } = useQuery<Paginated<HousePurchasePayment>>({
    queryKey: ["house-purchase-payments", selectedProjectId, period.dateFrom, period.dateTo, showCancelled, search, paymentsOrder, paymentsPage],
    queryFn: async () => {
      const params: Record<string, string | number | boolean> = { page: paymentsPage };
      if (selectedProjectId) params.project = selectedProjectId;
      if (period.dateFrom) params.date_from = period.dateFrom;
      if (period.dateTo) params.date_to = period.dateTo;
      if (!showCancelled) params.is_cancelled = false;
      if (search.trim()) params.search = search.trim();
      if (paymentsOrder) params.ordering = paymentsOrder;
      return (await apiClient.get("/finance/house-purchase-payments/", { params })).data;
    },
    enabled: tab === "purchases",
  });

  const { data: allowancesData, isLoading: loadingAllowances, isError: allowancesError, refetch: refetchAllowances } = useQuery<ApartmentAllowanceResponse>({
    queryKey: ["apartment-allowances", selectedProjectId, periodMonth, period.dateFrom, period.dateTo, showCancelled, search, allowancesOrder, allowancesPage],
    queryFn: async () => {
      const params: Record<string, string | number | boolean> = { page: allowancesPage };
      if (selectedProjectId) params.project = selectedProjectId;
      if (periodMonth) params.period_month = periodMonth;
      if (period.dateFrom) params.date_from = period.dateFrom;
      if (period.dateTo) params.date_to = period.dateTo;
      if (!showCancelled) params.is_cancelled = false;
      if (search.trim()) params.search = search.trim();
      if (allowancesOrder) params.ordering = allowancesOrder;
      return (await apiClient.get("/finance/apartment-allowances/", { params })).data;
    },
    enabled: tab === "allowance",
  });

  const housingExportParams = {
    report: tab === "purchases" ? "houses" : "allowances",
    project: selectedProjectId,
    date_from: period.dateFrom || undefined,
    date_to: period.dateTo || undefined,
  };
  const housingSuffix = periodFileSuffix(period);
  const housingBaseName = tab === "purchases" ? "sotib_olingan_uylar" : "kvartira_puli";

  const filteredHouses = housesData?.results ?? [];
  const payments = paymentsData?.results ?? [];
  const filteredAllowances = allowancesData?.results ?? [];

  const pageHouseTotals = useMemo(() => {
    const active = filteredHouses.filter((h) => !h.is_cancelled);
    const agreed = active.reduce((s, h) => s + Number(h.agreed_price_uzs), 0);
    const paid = active.reduce((s, h) => s + Number(h.paid_uzs), 0);
    return {
      count: active.length,
      agreed,
      paid,
      debt: agreed - paid,
    };
  }, [filteredHouses]);

  const houseTotals = housesData?.totals
    ? {
        count: housesData.totals.active_count,
        agreed: Number(housesData.totals.agreed_uzs),
        paid: Number(housesData.totals.paid_uzs),
        debt: Number(housesData.totals.debt_uzs),
      }
    : pageHouseTotals;

  const pageAllowanceTotals = useMemo(() => {
    const active = filteredAllowances.filter((a) => !a.is_cancelled);
    const total = active.reduce((s, a) => s + Number(a.amount_uzs), 0);
    const cash = active
      .filter((a) => a.payment_method === "CASH")
      .reduce((s, a) => s + Number(a.amount_uzs), 0);
    const bank = active
      .filter((a) => a.payment_method === "BANK_TRANSFER")
      .reduce((s, a) => s + Number(a.amount_uzs), 0);
    return { count: active.length, total, cash, bank };
  }, [filteredAllowances]);

  const allowanceTotals = allowancesData?.totals
    ? {
        count: allowancesData.totals.active_count,
        total: Number(allowancesData.totals.total_uzs),
        cash: Number(allowancesData.totals.cash_uzs),
        bank: Number(allowancesData.totals.bank_uzs),
      }
    : pageAllowanceTotals;

  const cancelMut = useMutation({
    mutationFn: async ({ endpoint, reason }: { endpoint: string; reason: string }) =>
      apiClient.post(endpoint, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Yozuv bekor qilindi va kassa balansi yangilandi.");
      queryClient.invalidateQueries({ queryKey: ["house-purchases"] });
      queryClient.invalidateQueries({ queryKey: ["house-purchase-payments"] });
      queryClient.invalidateQueries({ queryKey: ["apartment-allowances"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["daily-expenses"] });
      queryClient.invalidateQueries({ queryKey: ["monthly-charts"] });
      setCancelTarget(null);
      setCancelErr("");
    },
    onError: (err) => setCancelErr(extractErrorMessage(err)),
  });

  return (
    <div className="space-y-4">
      {/* Header + Tabs */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900">
            {tab === "purchases" ? "Sotib olingan uylar va to'lovlar" : "Kvartira puli (Ijara xarajatlari)"}
          </h1>
          <p className="text-[12px] text-slate-600">
            {tab === "purchases"
              ? "Obyektlar uchun sotib olingan uylar, kelishuv summalari va bosqichma-bosqich to'lovlar"
              : "Uyi buzilgan fuqarolarga vaqtincha yashash uchun oylik ijara va kompensatsiya to'lovlari"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!mode && (
            <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-[#F8FAFC] p-0.5" role="tablist" aria-label="Uylar va ijara bo'limlari">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "purchases"}
                onClick={() => setTab("purchases")}
                className={`px-3 py-1 rounded text-[12px] font-semibold transition-colors ${
                  tab === "purchases"
                    ? "bg-[#107C41] text-white"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                Sotib olingan uylar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "allowance"}
                onClick={() => setTab("allowance")}
                className={`px-3 py-1 rounded text-[12px] font-semibold transition-colors ${
                  tab === "allowance"
                    ? "bg-[#107C41] text-white"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                Kvartira puli
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => downloadReport("excel", housingExportParams, `${housingBaseName}_${housingSuffix}.xlsx`)}
            className="excel-btn-secondary"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => downloadReport("pdf", housingExportParams, `${housingBaseName}_${housingSuffix}.pdf`)}
            className="excel-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  tab === "purchases"
                    ? "/operator-desk?tab=houses&sub=house_purchase&mode=form"
                    : "/operator-desk?tab=rent&mode=form"
                )
              }
              className="excel-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab === "purchases" ? "Yangi uy" : "Kvartira puli"}</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      {tab === "purchases" ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="surface-card p-3">
            <div className="text-[12px] font-semibold text-slate-600">Sotib olingan uylar</div>
            <div className="text-[20px] font-bold text-slate-900 tabular-nums mt-1">
              {houseTotals.count} ta
            </div>
          </div>
          <div className="surface-card p-3">
            <div className="text-[12px] font-semibold text-slate-600">Kelishilgan summa (UZS)</div>
            <div className="text-[20px] font-bold text-slate-900 tabular-nums mt-1">
              {formatMoney(houseTotals.agreed)}
            </div>
          </div>
          <div className="surface-card p-3">
            <div className="text-[12px] font-semibold text-slate-600">To&apos;langan summa (UZS)</div>
            <div className="text-[20px] font-bold text-[#15803D] tabular-nums mt-1">
              {formatMoney(houseTotals.paid)}
            </div>
          </div>
          <div className="surface-card p-3">
            <div className="text-[12px] font-semibold text-slate-600">Qoldiq qarz (UZS)</div>
            <div
              className={`text-[20px] font-bold tabular-nums mt-1 ${
                houseTotals.debt > 0 ? "text-[#B91C1C]" : "text-slate-900"
              }`}
            >
              {formatMoney(houseTotals.debt)}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="surface-card p-3">
            <div className="text-[12px] font-semibold text-slate-600">
              Jami berilgan kvartira puli ({allowanceTotals.count} ta)
            </div>
            <div className="text-[20px] font-bold text-[#B91C1C] tabular-nums mt-1">
              {formatMoney(allowanceTotals.total)}
            </div>
          </div>
          <div className="surface-card p-3">
            <div className="text-[12px] font-semibold text-slate-600">Naqd puldan (UZS)</div>
            <div className="text-[20px] font-bold text-slate-900 tabular-nums mt-1">
              {formatMoney(allowanceTotals.cash)}
            </div>
          </div>
          <div className="surface-card p-3">
            <div className="text-[12px] font-semibold text-slate-600">Shotdan / Bank (UZS)</div>
            <div className="text-[20px] font-bold text-slate-900 tabular-nums mt-1">
              {formatMoney(allowanceTotals.bank)}
            </div>
          </div>
        </div>
      )}

      {/* Filter bar */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
          <div className="relative flex-1 max-w-xs">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="housing-search"
              name="housing_search"
              type="text"
              value={search}
              onChange={(e) => {
                resetAllPages();
                setSearch(e.target.value);
              }}
              aria-label="Qidirish"
              placeholder={
                tab === "purchases"
                  ? "Uy egasi, manzil, kadastr..."
                  : "Oluvchi F.I.Sh, telefon, izoh..."
              }
              className="excel-input pl-8 w-full text-[12.5px]"
            />
          </div>

          <DatePeriodPicker
            value={period}
            onChange={(next) => {
              resetAllPages();
              setPeriod(next);
            }}
            onExportExcel={() => downloadReport("excel", housingExportParams, `${housingBaseName}_${housingSuffix}.xlsx`)}
            onExportPdf={() => downloadReport("pdf", housingExportParams, `${housingBaseName}_${housingSuffix}.pdf`)}
          />

          {tab === "purchases" ? (
            <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-[#F8FAFC] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setHousesPage(1);
                  setOnlyDebt(false);
                }}
                className={`px-2.5 py-1 rounded text-[12px] font-medium ${
                  !onlyDebt ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
                }`}
              >
                Hammasi
              </button>
              <button
                type="button"
                onClick={() => {
                  setHousesPage(1);
                  setOnlyDebt(true);
                }}
                className={`px-2.5 py-1 rounded text-[12px] font-medium ${
                  onlyDebt ? "bg-white text-[#B91C1C] shadow-sm" : "text-slate-600"
                }`}
              >
                Qarzi borlar
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <label htmlFor="allowance-month-filter" className="text-[12px] font-medium text-slate-600">
                Oy:
              </label>
              <input
                id="allowance-month-filter"
                name="period_month"
                type="month"
                value={periodMonth}
                onChange={(e) => {
                  setAllowancesPage(1);
                  setPeriodMonth(e.target.value);
                }}
                className="excel-input text-[12px]"
              />
              {periodMonth && (
                <button
                  type="button"
                  onClick={() => {
                    setAllowancesPage(1);
                    setPeriodMonth("");
                  }}
                  className="text-[12px] text-slate-600 hover:text-slate-900 underline"
                >
                  Tozalash
                </button>
              )}
            </div>
          )}
        </div>

        <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-700 cursor-pointer">
          <input
            id="housing-show-cancelled"
            name="show_cancelled"
            type="checkbox"
            checked={showCancelled}
            onChange={(e) => {
              resetAllPages();
              setShowCancelled(e.target.checked);
            }}
          />
          <span>Bekor qilinganlarni ko&apos;rsatish</span>
        </label>
      </div>

      {/* Main Content Tables */}
      {((tab === "purchases" && (housesError || paymentsError)) || (tab === "allowance" && allowancesError)) && (
        <div role="alert" className="surface-card border-red-300 bg-red-50 text-red-800 px-3.5 py-2.5 text-[13px] flex items-center justify-between gap-2">
          <span>Ma&apos;lumotlarni yuklashda xatolik yuz berdi.</span>
          <button
            type="button"
            onClick={() => {
              if (tab === "purchases") {
                refetchHouses();
                refetchPayments();
              } else {
                refetchAllowances();
              }
            }}
            className="excel-btn-secondary text-[12px]"
          >
            Qayta yuklash
          </button>
        </div>
      )}
      {tab === "purchases" ? (
        <div className="space-y-4">
          <section className="surface-card overflow-x-auto">
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
              Sotib olingan uylar ro&apos;yxati
            </div>
            <table className="excel-table">
              <thead>
                <tr>
                  <SortableTh label="Sana / Kadastr" field="date" ordering={housesOrder} onSort={(o) => { setHousesPage(1); setHousesOrder(o); }} />
                  <SortableTh label="Loyiha" field="project__name" ordering={housesOrder} onSort={(o) => { setHousesPage(1); setHousesOrder(o); }} />
                  <SortableTh label="Uy egasi / Telefon" field="owner_name" ordering={housesOrder} onSort={(o) => { setHousesPage(1); setHousesOrder(o); }} />
                  <th>Manzil</th>
                  <SortableTh label="Kelishilgan" field="agreed_price_uzs" ordering={housesOrder} onSort={(o) => { setHousesPage(1); setHousesOrder(o); }} align="right" />
                  <SortableTh label="To'langan" field="paid_uzs_agg" ordering={housesOrder} onSort={(o) => { setHousesPage(1); setHousesOrder(o); }} align="right" />
                  <th className="text-right">Qarz</th>
                  {canWrite && <th className="text-right">Amal</th>}
                </tr>
              </thead>
              <tbody>
                {loadingHouses ? (
                  <tr>
                    <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-500">
                      Yuklanmoqda...
                    </td>
                  </tr>
                ) : filteredHouses.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-500">
                      Sotib olingan uylar topilmadi.
                    </td>
                  </tr>
                ) : (
                  filteredHouses.map((h) => {
                    const debt = Number(h.debt_uzs);
                    return (
                      <tr
                        key={h.id}
                        onDoubleClick={() => {
                          if (!canWrite) return;
                          navigate(`/operator-desk?tab=houses&sub=house_purchase&${h.doc_group ? `doc_group=${h.doc_group}` : `doc=${h.id}`}`);
                        }}
                        className={`${canWrite ? "cursor-pointer " : ""}${h.is_cancelled ? "row-cancelled" : ""}`}
                      >
                        <td className="whitespace-nowrap">
                          <div className="font-medium text-slate-900">{h.date}</div>
                          {h.doc_number && (
                            <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{h.doc_number}</div>
                          )}
                          {h.cadastral_number && (
                            <div className="text-[11px] text-slate-500">{h.cadastral_number}</div>
                          )}
                        </td>
                        <td className="text-[12px] text-slate-700">{h.project_name}</td>
                        <td>
                          <div className="font-semibold text-slate-900">{h.owner_name}</div>
                          {h.owner_phone && (
                            <div className="text-[11px] text-slate-500 tabular-nums">{h.owner_phone}</div>
                          )}
                        </td>
                        <td>
                          <div className="text-slate-800">{h.house_address}</div>
                          {h.notes && <div className="text-[11px] text-slate-500">{h.notes}</div>}
                        </td>
                        <td className="num-cell font-medium">
                          <div>{formatMoney(h.agreed_price_uzs)}</div>
                          {h.currency === "USD" && (
                            <div className="text-[11px] text-slate-500">
                              ${formatMoney(h.agreed_price)}
                            </div>
                          )}
                        </td>
                        <td className="num-cell font-semibold text-[#15803D]">
                          {formatMoney(h.paid_uzs)}
                        </td>
                        <td
                          className={`num-cell font-semibold ${
                            debt > 0 ? "text-[#B91C1C]" : "text-slate-500"
                          }`}
                        >
                          {h.is_cancelled ? "Bekor" : debt > 0 ? formatMoney(h.debt_uzs) : "To'langan"}
                        </td>
                        {canWrite && (
                          <td className="text-right whitespace-nowrap">
                            {!h.is_cancelled ? (
                              <div className="inline-flex items-center gap-1">
                                {debt > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      navigate(
                                        `/operator-desk?tab=houses&sub=house_payment&house=${h.id}`
                                      )
                                    }
                                    className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[11.5px] font-semibold text-[#107C41] bg-emerald-50 hover:bg-emerald-100 rounded"
                                  >
                                    <Wallet className="w-3 h-3" aria-hidden="true" />
                                    <span>To&apos;lov</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCancelErr("");
                                    setCancelTarget({
                                      endpoint: `/finance/house-purchases/${h.id}/cancel/`,
                                      label: `Sotib olingan uy #${h.id} — ${h.owner_name} (${h.house_address})`,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[11.5px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                                >
                                  <Ban className="w-3 h-3" aria-hidden="true" />
                                  <span>Bekor</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500">{h.cancel_reason}</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
              {filteredHouses.length > 0 && (
                <tfoot>
                  <tr className="total-row">
                    <td colSpan={4}>SAHIFA JAMI ({pageHouseTotals.count} ta faol uy):</td>
                    <td className="num-cell">{formatMoney(pageHouseTotals.agreed)}</td>
                    <td className="num-cell text-[#15803D]">{formatMoney(pageHouseTotals.paid)}</td>
                    <td className="num-cell text-[#B91C1C]">{formatMoney(pageHouseTotals.debt)}</td>
                    {canWrite && <td />}
                  </tr>
                </tfoot>
              )}
            </table>
            <PaginationBar
              page={housesPage}
              totalCount={housesData?.count ?? 0}
              onPageChange={setHousesPage}
            />
          </section>

          {/* Installment Payments History */}
          <section className="surface-card overflow-x-auto">
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
              Uy bo&apos;yicha berilgan to&apos;lovlar tarixi
            </div>
            <table className="excel-table">
              <thead>
                <tr>
                  <SortableTh label="Sana" field="date" ordering={paymentsOrder} onSort={(o) => { setPaymentsPage(1); setPaymentsOrder(o); }} />
                  <SortableTh label="Loyiha" field="project__name" ordering={paymentsOrder} onSort={(o) => { setPaymentsPage(1); setPaymentsOrder(o); }} />
                  <SortableTh label="Uy egasi / Manzil" field="house_purchase__owner_name" ordering={paymentsOrder} onSort={(o) => { setPaymentsPage(1); setPaymentsOrder(o); }} />
                  <th>Usul</th>
                  <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={paymentsOrder} onSort={(o) => { setPaymentsPage(1); setPaymentsOrder(o); }} align="right" />
                  <th>Izoh</th>
                  {canWrite && <th className="text-right">Amal</th>}
                </tr>
              </thead>
              <tbody>
                {loadingPayments ? (
                  <tr>
                    <td colSpan={canWrite ? 7 : 6} className="text-center py-5 text-slate-500">
                      Yuklanmoqda...
                    </td>
                  </tr>
                ) : payments.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 7 : 6} className="text-center py-5 text-slate-500">
                      Hozircha to&apos;lovlar mavjud emas.
                    </td>
                  </tr>
                ) : (
                  payments.map((p) => (
                    <tr
                      key={p.id}
                      onDoubleClick={() => {
                        if (!canWrite) return;
                        navigate(`/operator-desk?tab=houses&sub=house_payment&${p.doc_group ? `doc_group=${p.doc_group}` : `doc=${p.id}`}`);
                      }}
                      className={`${canWrite ? "cursor-pointer " : ""}${p.is_cancelled ? "row-cancelled" : ""}`}
                    >
                      <td className="whitespace-nowrap">
                        {p.date}
                        {p.doc_number && (
                          <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{p.doc_number}</div>
                        )}
                      </td>
                      <td className="text-[12px] text-slate-700">{p.project_name}</td>
                      <td>
                        <div className="font-medium text-slate-900">{p.owner_name}</div>
                        <div className="text-[11px] text-slate-500">{p.house_address}</div>
                      </td>
                      <td>
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                            p.payment_method === "CASH"
                              ? "bg-amber-50 text-amber-800"
                              : "bg-sky-50 text-sky-800"
                          }`}
                        >
                          {paymentMethodLabel(p.payment_method)}
                        </span>
                      </td>
                      <td className="num-cell font-semibold text-[#15803D]">
                        {formatMoney(p.amount_uzs)}
                      </td>
                      <td className="text-[12px] text-slate-600">{p.notes || "-"}</td>
                      {canWrite && (
                        <td className="text-right whitespace-nowrap">
                          {!p.is_cancelled ? (
                            <button
                              type="button"
                              onClick={() => {
                                setCancelErr("");
                                setCancelTarget({
                                  endpoint: `/finance/house-purchase-payments/${p.id}/cancel/`,
                                  label: `Uy to'lovi #${p.id} — ${p.owner_name} (${formatMoney(p.amount_uzs)} UZS)`,
                                });
                              }}
                              className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[11.5px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                            >
                              <Ban className="w-3 h-3" aria-hidden="true" />
                              <span>Bekor</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-500">{p.cancel_reason}</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <PaginationBar
              page={paymentsPage}
              totalCount={paymentsData?.count ?? 0}
              onPageChange={setPaymentsPage}
            />
          </section>
        </div>
      ) : (
        <section className="surface-card overflow-x-auto">
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
            Odamlarga berilgan kvartira puli (ijara)
          </div>
          <table className="excel-table">
            <thead>
              <tr>
                <SortableTh label="Sana" field="date" ordering={allowancesOrder} onSort={(o) => { setAllowancesPage(1); setAllowancesOrder(o); }} />
                <SortableTh label="Loyiha" field="project__name" ordering={allowancesOrder} onSort={(o) => { setAllowancesPage(1); setAllowancesOrder(o); }} />
                <SortableTh label="Oluvchi / Telefon" field="recipient_name" ordering={allowancesOrder} onSort={(o) => { setAllowancesPage(1); setAllowancesOrder(o); }} />
                <SortableTh label="Qaysi oy" field="period_month" ordering={allowancesOrder} onSort={(o) => { setAllowancesPage(1); setAllowancesOrder(o); }} />
                <th>Bog&apos;langan uy</th>
                <th>Usul</th>
                <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={allowancesOrder} onSort={(o) => { setAllowancesPage(1); setAllowancesOrder(o); }} align="right" />
                {canWrite && <th className="text-right">Amal</th>}
              </tr>
            </thead>
            <tbody>
              {loadingAllowances ? (
                <tr>
                  <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-500">
                    Yuklanmoqda...
                  </td>
                </tr>
              ) : filteredAllowances.length === 0 ? (
                <tr>
                  <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-500">
                    Kvartira puli yozuvlari topilmadi.
                  </td>
                </tr>
              ) : (
                filteredAllowances.map((a) => (
                  <tr
                    key={a.id}
                    onDoubleClick={() => {
                      if (!canWrite) return;
                      navigate(`/operator-desk?tab=rent&${a.doc_group ? `doc_group=${a.doc_group}` : `doc=${a.id}`}`);
                    }}
                    className={`${canWrite ? "cursor-pointer " : ""}${a.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="whitespace-nowrap">
                      {a.date}
                      {a.doc_number && (
                        <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{a.doc_number}</div>
                      )}
                    </td>
                    <td className="text-[12px] text-slate-700">{a.project_name}</td>
                    <td>
                      <div className="font-semibold text-slate-900">{a.recipient_name}</div>
                      {a.recipient_phone && (
                        <div className="text-[11px] text-slate-500 tabular-nums">{a.recipient_phone}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap font-medium text-slate-800">
                      {a.period_month || "-"}
                    </td>
                    <td className="text-[12px] text-slate-600">
                      <div>{a.house_label || "-"}</div>
                      {a.notes && <div className="text-[11px] text-slate-500">{a.notes}</div>}
                    </td>
                    <td>
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                          a.payment_method === "CASH"
                            ? "bg-amber-50 text-amber-800"
                            : "bg-sky-50 text-sky-800"
                        }`}
                      >
                        {paymentMethodLabel(a.payment_method)}
                      </span>
                    </td>
                    <td className="num-cell font-semibold text-[#B91C1C]">
                      <div>{formatMoney(a.amount_uzs)}</div>
                      {a.currency === "USD" && (
                        <div className="text-[11px] text-slate-500">${formatMoney(a.amount)}</div>
                      )}
                    </td>
                    {canWrite && (
                      <td className="text-right whitespace-nowrap">
                        {!a.is_cancelled ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/finance/apartment-allowances/${a.id}/cancel/`,
                                label: `Kvartira puli #${a.id} — ${a.recipient_name} (${formatMoney(a.amount_uzs)} UZS)`,
                              });
                            }}
                            className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[11.5px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            <Ban className="w-3 h-3" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">{a.cancel_reason}</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
            {filteredAllowances.length > 0 && (
              <tfoot>
                <tr className="total-row">
                  <td colSpan={6}>SAHIFA JAMI ({pageAllowanceTotals.count} ta faol to&apos;lov):</td>
                  <td className="num-cell text-[#B91C1C]">{formatMoney(pageAllowanceTotals.total)}</td>
                  {canWrite && <td />}
                </tr>
              </tfoot>
            )}
          </table>
          <PaginationBar
            page={allowancesPage}
            totalCount={allowancesData?.count ?? 0}
            onPageChange={setAllowancesPage}
          />
        </section>
      )}

      <CancelModal
        open={Boolean(cancelTarget)}
        title={cancelTarget?.label ?? ""}
        loading={cancelMut.isPending}
        error={cancelErr}
        onConfirm={(reason) => {
          if (cancelTarget) cancelMut.mutate({ endpoint: cancelTarget.endpoint, reason });
        }}
        onClose={() => {
          setCancelTarget(null);
          setCancelErr("");
        }}
      />
    </div>
  );
}
