import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Banknote,
  CalendarDays,
  Download,
  FileText,
  Home,
  KeyRound,
  Landmark,
  Package,
  Pencil,
  Receipt,
  RefreshCw,
  Sigma,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { BrigadePayDebtModal, type BrigadePayTarget } from "../components/BrigadePayDebtModal";
import { DatePeriodPicker } from "../components/DatePeriodPicker";
import { FormaModal } from "../components/ListShell";
import { MaterialCardsGrid } from "../components/MaterialCardsGrid";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { buildPeriod, periodFileSuffix, type PeriodValue } from "../utils/dateRange";
import { formatMoney } from "../utils/format";
import type {
  Brigade,
  ConstructionProject,
  DashboardResponse,
  FinanceMethodCard,
  FinanceTotalCard,
  MaterialCard,
  Paginated,
} from "../types";

type DashTab = "summary" | "materials" | "brigades" | "projects" | "all";
const DASH_TAB_KEY = "qurilish_dash_tab_v1";

function loadDashTab(): DashTab {
  try {
    const v = localStorage.getItem(DASH_TAB_KEY) as DashTab | null;
    if (v && ["summary", "materials", "brigades", "projects", "all"].includes(v)) return v;
  } catch {
    // ignore storage errors
  }
  return "summary";
}

export function DashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useUIStore((s) => s.setSelectedProjectId);
  const addToast = useUIStore((s) => s.addToast);
  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const [dashTab, setDashTab] = useState<DashTab>(loadDashTab);
  const [period, setPeriod] = useState<PeriodValue>(() => buildPeriod("all"));
  const [editingBrigade, setEditingBrigade] = useState<{
    id: number;
    project: string;
    name: string;
    leader_name: string;
    phone: string;
    specialty: string;
  } | null>(null);
  const [brigadeErr, setBrigadeErr] = useState("");
  const [payTarget, setPayTarget] = useState<BrigadePayTarget | null>(null);

  const { data: brigades = [] } = useQuery<Brigade[]>({
    queryKey: ["brigades", selectedProjectId],
    queryFn: async () =>
      (await apiClient.get("/finance/brigades/", { params: { project: selectedProjectId || undefined } })).data,
    enabled: canWrite,
  });
  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
    enabled: Boolean(editingBrigade),
  });
  const projects = projectsData?.results ?? [];

  const renameBrigadeMutation = useMutation({
    mutationFn: async (payload: {
      id: number;
      project: number | null;
      name: string;
      leader_name: string;
      phone: string;
      specialty: string;
    }) => {
      const { id, ...body } = payload;
      return (await apiClient.patch(`/finance/brigades/${id}/`, body)).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["worker-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["brigades"] });
      setEditingBrigade(null);
      setBrigadeErr("");
      addToast("success", "Brigada nomi yangilandi");
    },
    onError: (err) => setBrigadeErr(extractErrorMessage(err)),
  });

  const selectDashTab = (next: DashTab) => {
    setDashTab(next);
    try {
      localStorage.setItem(DASH_TAB_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const dashExportParams = {
    report: "dashboard",
    project: selectedProjectId,
    date_from: period.dateFrom || undefined,
    date_to: period.dateTo || undefined,
  };
  const dashSuffix = periodFileSuffix(period);

  const { data, isLoading, isError, refetch } = useQuery<DashboardResponse>({
    queryKey: ["dashboard", selectedProjectId, period.dateFrom, period.dateTo],
    queryFn: async () => {
      const params: Record<string, string | number> = {};
      if (selectedProjectId) params.project = selectedProjectId;
      if (period.dateFrom) params.date_from = period.dateFrom;
      if (period.dateTo) params.date_to = period.dateTo;
      return (await apiClient.get("/finance/dashboard/", { params })).data;
    },
  });

  const cards = data?.cards ?? [];
  const totals = data?.summary_totals;
  const opshiyCard = cards.find((c): c is FinanceTotalCard => c.kind === "finance_total");
  const cashCard = cards.find((c): c is FinanceMethodCard => c.kind === "finance_cash");
  const bankCard = cards.find((c): c is FinanceMethodCard => c.kind === "finance_bank");
  const materialCards = cards.filter((c): c is MaterialCard => c.kind === "material");

  const totalCostRow =
    Number(totals?.materials_total_cost_uzs ?? 0) +
    Number(totals?.food_total_cost_uzs ?? 0) +
    Number(totals?.payroll_accrued_uzs ?? 0) +
    Number(totals?.opening_expense_uzs ?? 0) +
    Number(totals?.extra_expense_uzs ?? 0) +
    Number(totals?.houses_agreed_uzs ?? 0) +
    Number(totals?.apartment_allowance_uzs ?? 0);
  const totalPaidRow =
    Number(totals?.materials_paid_uzs ?? 0) +
    Number(totals?.food_paid_uzs ?? 0) +
    Number(totals?.payroll_paid_uzs ?? 0) +
    Number(totals?.opening_expense_uzs ?? 0) +
    Number(totals?.extra_expense_uzs ?? 0) +
    Number(totals?.houses_paid_uzs ?? 0) +
    Number(totals?.apartment_allowance_uzs ?? 0);
  const totalDebtRow = Number(totals?.total_debt_uzs ?? 0);

  const sectionCards = [
    {
      key: "materials",
      title: "Qurilish mahsulotlari",
      meta: `${totals?.materials_count ?? 0} ta tur`,
      cost: totals?.materials_total_cost_uzs ?? 0,
      paid: totals?.materials_paid_uzs ?? 0,
      debt: Number(totals?.materials_debt_uzs ?? 0),
      route: "/materials",
      icon: Package,
    },
    {
      key: "food",
      title: "Oziq-ovqat (Kirim / Chiqim)",
      meta: `${totals?.food_products_count ?? 0} ta mahsulot`,
      cost: totals?.food_total_cost_uzs ?? 0,
      paid: totals?.food_paid_uzs ?? 0,
      debt: Number(totals?.food_debt_uzs ?? 0),
      route: "/food",
      icon: UtensilsCrossed,
    },
    {
      key: "payroll",
      title: "Ishchilar haqi",
      meta: "Brigada va ustalar",
      cost: totals?.payroll_accrued_uzs ?? 0,
      paid: totals?.payroll_paid_uzs ?? 0,
      debt: Number(totals?.payroll_debt_uzs ?? 0),
      route: "/payroll",
      icon: Users,
    },
    {
      key: "houses",
      title: "Sotib olingan uylar",
      meta: `${totals?.houses_count ?? 0} ta uy`,
      cost: totals?.houses_agreed_uzs ?? 0,
      paid: totals?.houses_paid_uzs ?? 0,
      debt: Number(totals?.houses_debt_uzs ?? 0),
      route: "/houses",
      icon: Home,
    },
    {
      key: "allowance",
      title: "Kvartira puli (ijara)",
      meta: "Oylik kompensatsiya",
      cost: totals?.apartment_allowance_uzs ?? 0,
      paid: totals?.apartment_allowance_uzs ?? 0,
      debt: 0,
      route: "/rent",
      icon: KeyRound,
    },
    {
      key: "opening_expense",
      title: "Ostatka (Boshlang'ich xarajat)",
      meta: "Oldingi xarajat + keyingi qo'shilganlar",
      cost: totals?.opening_expense_uzs ?? 0,
      paid: totals?.subsequent_expense_uzs ?? 0,
      debt: Number(totals?.opening_expense_uzs ?? 0) + Number(totals?.subsequent_expense_uzs ?? 0),
      route: "/opening-balances?tab=expenses",
      icon: Landmark,
      l1: "Ostatka (Boshlang'ich):",
      l2: "Keyingi xarajat:",
      l3: "Jami xarajat:",
      neutralLast: true,
    },
    {
      key: "extra",
      title: "Qo'shimcha xarajatlar",
      meta: "Texnika, transport, boshqa",
      cost: totals?.extra_expense_uzs ?? 0,
      paid: totals?.extra_expense_uzs ?? 0,
      debt: 0,
      route: "/daily-expenses",
      icon: Receipt,
      l1: "Xarid / Hisob:",
      l2: "Berilgan:",
      l3: "Qarz:",
    },
    {
      key: "director_cash",
      title: "Boshliqlar kassa",
      meta: "Kassadan olish va qaytarish",
      cost: totals?.director_taken_uzs ?? 0,
      paid: totals?.director_returned_uzs ?? 0,
      debt: Number(totals?.director_held_uzs ?? 0),
      route: "/director-cash",
      icon: Wallet,
      l1: "Kassadan olgan:",
      l2: "Qaytargan:",
      l3: "Qo'lida (Qoldiq):",
    },
    {
      key: "debtors",
      title: "Qarzdorlar (Bizga qarz)",
      meta: "Daftardagi debitor qarzlar",
      cost: totals?.debtors_total_uzs ?? 0,
      paid: totals?.debtors_paid_uzs ?? 0,
      debt: Number(totals?.debtors_remaining_uzs ?? 0),
      route: "/opening-balances?tab=debtors",
      icon: UserCheck,
      l1: "Jami qarz:",
      l2: "Qaytarilgan:",
      l3: "Qolgan qarz:",
    },
    {
      key: "daily",
      title: "Kunlik xarajat (Bugun)",
      meta: data?.today_date || "Bugungi kun",
      cost: data?.today_expense_uzs ?? 0,
      paid: data?.today_cash_expense_uzs ?? 0,
      debt: Number(data?.today_bank_expense_uzs ?? 0),
      route: "/daily-expenses",
      icon: CalendarDays,
      l1: "Bugungi jami:",
      l2: "Naqd:",
      l3: "Shotdan:",
      neutralLast: true,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[18px] font-bold text-slate-900">Asosiy Panel</h1>
        <div className="flex flex-wrap items-center gap-1.5">
          <DatePeriodPicker
            value={period}
            onChange={setPeriod}
            onExportExcel={() => downloadReport("excel", dashExportParams, `asosiy_panel_${dashSuffix}.xlsx`)}
            onExportPdf={() => downloadReport("pdf", dashExportParams, `asosiy_panel_${dashSuffix}.pdf`)}
          />
          <button type="button" onClick={() => refetch()} className="excel-btn-secondary">
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Yangilash</span>
          </button>
          <button
            type="button"
            onClick={() => downloadReport("excel", dashExportParams, `asosiy_panel_${dashSuffix}.xlsx`)}
            className="excel-btn-primary"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => downloadReport("pdf", dashExportParams, `asosiy_panel_${dashSuffix}.pdf`)}
            className="excel-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Top Executive KPI Cards */}
      {isError && (
        <div role="alert" className="surface-card border-red-300 bg-red-50 text-red-800 px-3.5 py-2.5 text-[13px] flex items-center justify-between gap-2">
          <span>Asosiy panel ma&apos;lumotlarini yuklashda xatolik yuz berdi.</span>
          <button type="button" onClick={() => refetch()} className="excel-btn-secondary text-[12px]">
            Qayta yuklash
          </button>
        </div>
      )}
      {isLoading ? (
        <div className="surface-card p-8 text-center text-slate-600">Ma&apos;lumotlar yuklanmoqda...</div>
      ) : (
        <section aria-label="Asosiy moliyaviy ko'rsatkichlar" className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* 1. Jami xarajatlar yig'indisi */}
          <button
            type="button"
            onClick={() => navigate("/monthly-charts")}
            className="surface-card text-left border-t-[3px] border-t-[#B91C1C] p-3.5 hover:border-[#107C41] transition-colors flex flex-col justify-between"
          >
            <div>
              <div className="text-[12px] font-semibold text-slate-600">Jami xarajatlar yig&apos;indisi (so&apos;m)</div>
              <div className="text-[22px] font-bold tabular-nums mt-1 text-[#B91C1C]">
                {formatMoney(opshiyCard?.total_expense_uzs)}
              </div>
            </div>
            <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] space-y-1 text-[12px]">
              <div className="grid grid-cols-2 gap-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Naqd xarajat:</span>
                  <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(cashCard?.expense_uzs)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Shotdan xarajat:</span>
                  <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(bankCard?.expense_uzs)}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                <div className="flex justify-between gap-2">
                  <span>Ostatka:</span>
                  <span className="font-semibold text-slate-800 tabular-nums">{formatMoney(totals?.opening_expense_uzs)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Keyingi:</span>
                  <span className="font-semibold text-slate-800 tabular-nums">{formatMoney(totals?.subsequent_expense_uzs)}</span>
                </div>
              </div>
            </div>
          </button>

          {/* 2. Bugungi kunlik xarajat */}
          <button
            type="button"
            onClick={() => navigate("/daily-expenses")}
            className="surface-card text-left border-t-[3px] border-t-[#107C41] p-3.5 hover:border-[#107C41] transition-colors flex flex-col justify-between"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[12px] font-semibold text-slate-600">
                  Kunlik xarajat — Bugun ({data?.today_date || ""})
                </div>
                <div className="text-[22px] font-bold tabular-nums mt-1 text-slate-900">
                  {formatMoney(data?.today_expense_uzs)}
                </div>
              </div>
              <CalendarDays className="w-4 h-4 text-[#107C41] shrink-0 mt-0.5" aria-hidden="true" />
            </div>
            <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] grid grid-cols-2 gap-2 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Bugun naqd:</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(data?.today_cash_expense_uzs ?? 0)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Bugun shotdan:</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(data?.today_bank_expense_uzs ?? 0)}</span>
              </div>
            </div>
          </button>

          {/* 3. Jami qarzdorlik (Bizning qarz) */}
          <button
            type="button"
            onClick={() => navigate("/reports")}
            className="surface-card text-left border-t-[3px] border-t-[#D97706] p-3.5 hover:border-[#107C41] transition-colors flex flex-col justify-between"
          >
            <div>
              <div className="text-[12px] font-semibold text-slate-600">
                Jami qarzdorlik — Bizning qarz (so&apos;m)
              </div>
              <div
                className={`text-[22px] font-bold tabular-nums mt-1 ${
                  totalDebtRow > 0 ? "text-[#B91C1C]" : "text-[#15803D]"
                }`}
              >
                {formatMoney(totalDebtRow)}
              </div>
            </div>
            <div className="mt-2 pt-2 border-t border-[#E2E8F0] space-y-0.5 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">{Number(totals?.materials_debt_uzs ?? 0) < 0 ? "Mahsulot avansi:" : "Mahsulot qarzi:"}</span>
                <span className={`font-semibold tabular-nums ${Number(totals?.materials_debt_uzs ?? 0) < 0 ? "text-[#107C41]" : "text-slate-900"}`}>
                  {formatMoney(Math.abs(Number(totals?.materials_debt_uzs ?? 0)))}
                </span>
              </div>
              {Number(totals?.food_debt_uzs ?? 0) !== 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">{Number(totals?.food_debt_uzs ?? 0) < 0 ? "Oziq-ovqat avansi:" : "Oziq-ovqat qarzi:"}</span>
                  <span className={`font-semibold tabular-nums ${Number(totals?.food_debt_uzs ?? 0) < 0 ? "text-[#107C41]" : "text-slate-900"}`}>
                    {formatMoney(Math.abs(Number(totals?.food_debt_uzs ?? 0)))}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Ishchi haqi qarzi:</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatMoney(totals?.payroll_debt_uzs)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Uylar qarzi:</span>
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatMoney(totals?.houses_debt_uzs)}
                </span>
              </div>
            </div>
          </button>
        </section>
      )}

      {/* 1C Dashboard Section Switcher */}
      <div className="surface-card px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Asosiy panel bo'limlari">
          {(
            [
              ["summary", `Bo'limlar jamlanmasi (${sectionCards.length})`],
              ["materials", `Qurilish mahsulotlari (${materialCards.length})`],
              ["brigades", `Brigadalar (${data?.brigade_cards?.length ?? 0})`],
              ["projects", `Loyihalar (${data?.project_comparison?.length ?? 0})`],
              ["all", "Barchasi"],
            ] as [DashTab, string][]
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={dashTab === k}
              onClick={() => selectDashTab(k)}
              className={`px-2.5 py-1 rounded-[4px] text-[12px] font-semibold transition-colors ${
                dashTab === k
                  ? "bg-[#107C41] text-white"
                  : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500 hidden sm:inline">
          Tez o&apos;tish: <kbd className="px-1 py-0.5 bg-slate-50 border border-[#CBD5E1] rounded">Ctrl+K</kbd>
        </span>
      </div>

      {/* Section Summary Cards (Full Width 3x2 grid) */}
      {(dashTab === "summary" || dashTab === "all") && (
      <section className="surface-card">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <h2 className="font-bold text-[13px] text-slate-900">
            Bo&apos;limlar bo&apos;yicha jamlanma (UZS)
          </h2>
          <span className="text-[11px] text-slate-600">Batafsil ko&apos;rish uchun bosing</span>
        </div>
        <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {sectionCards.map((item) => {
            const Icon = item.icon;
            const isNeutral = "neutralLast" in item && item.neutralLast;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigate(item.route)}
                className="text-left rounded-[6px] border border-[#E2E8F0] bg-white p-3 hover:border-[#107C41] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#107C41] transition-colors flex flex-col justify-between gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-[5px] bg-[#ECFDF5] text-[#107C41] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-semibold text-[13px] text-slate-900 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-600 truncate">{item.meta}</div>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-1" aria-hidden="true" />
                </div>

                <div className="pt-2 border-t border-[#E2E8F0] space-y-1 text-[12px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{("l1" in item && item.l1) || "Xarid / Hisob:"}</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatMoney(item.cost)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">{("l2" in item && item.l2) || "Berilgan:"}</span>
                    <span className="font-semibold text-[#15803D] tabular-nums">
                      {formatMoney(item.paid)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">
                      {!isNeutral && item.debt < 0 ? "Avans:" : ("l3" in item && item.l3) || "Qarz:"}
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        isNeutral
                          ? "text-slate-900"
                          : item.debt > 0
                          ? "text-[#B91C1C]"
                          : item.debt < 0
                          ? "text-[#107C41]"
                          : "text-slate-600"
                      }`}
                    >
                      {!isNeutral && item.debt < 0 ? formatMoney(Math.abs(item.debt)) : formatMoney(item.debt)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}

          {/* 6th Summary Card: JAMI */}
          <div className="rounded-[6px] border border-[#CBD5E1] bg-[#F8FAFC] p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-[5px] bg-[#107C41] text-white flex items-center justify-center shrink-0">
                <Sigma className="w-4 h-4" aria-hidden="true" />
              </span>
              <div>
                <div className="font-bold text-[13px] text-slate-900">JAMI (Barcha bo&apos;limlar)</div>
                <div className="text-[11px] text-slate-600">Umumiy yig&apos;indi</div>
              </div>
            </div>

            <div className="pt-2 border-t border-[#CBD5E1] space-y-1 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-700 font-medium">Jami hisob:</span>
                <span className="font-bold text-slate-900 tabular-nums">{formatMoney(totalCostRow)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-700 font-medium">Jami berilgan:</span>
                <span className="font-bold text-[#15803D] tabular-nums">{formatMoney(totalPaidRow)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-700 font-medium">Jami qarz:</span>
                <span
                  className={`font-bold tabular-nums ${
                    totalDebtRow > 0 ? "text-[#B91C1C]" : "text-slate-700"
                  }`}
                >
                  {formatMoney(totalDebtRow)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* Brigade Summary Cards */}
      {(dashTab === "brigades" || dashTab === "all") && (data?.brigade_cards?.length ?? 0) > 0 && (
        <section className="surface-card">
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <h2 className="font-bold text-[13px] text-slate-900">
              Brigadalar hisob-kitobi (UZS)
            </h2>
            <button
              type="button"
              onClick={() => navigate("/payroll")}
              className="text-[11.5px] font-semibold text-[#107C41] hover:underline"
            >
              Barchasini ko&apos;rish →
            </button>
          </div>
          <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(data?.brigade_cards ?? []).map((b, idx) => {
              const debt = Number(b.debt_uzs);
              const route =
                b.brigade_id !== null
                  ? `/payroll?brigade=${b.brigade_id}`
                  : `/payroll?search=${encodeURIComponent(b.name)}`;
              return (
                <div
                  key={`${b.brigade_id ?? "legacy"}-${idx}`}
                  className="text-left rounded-[6px] border border-[#E2E8F0] bg-white p-3 hover:border-[#107C41] transition-colors flex flex-col justify-between gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(route)}
                      className="flex-1 text-left flex items-center gap-2 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#107C41] rounded"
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
                    <div className="flex items-center gap-0.5 shrink-0">
                      {canWrite && b.brigade_id !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setBrigadeErr("");
                            setEditingBrigade({
                              id: b.brigade_id!,
                              project: b.project ? String(b.project) : "",
                              name: b.name,
                              leader_name: b.leader_name,
                              phone: b.phone,
                              specialty: b.specialty,
                            });
                          }}
                          title="Brigada nomini o'zgartirish"
                          aria-label={`${b.name} nomini o'zgartirish`}
                          className="p-1.5 rounded hover:bg-slate-100 text-slate-600 hover:text-[#107C41]"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate(route)}
                        aria-label={`${b.name} sahifasiga o'tish`}
                        className="p-1.5 rounded hover:bg-slate-100 text-slate-500 hover:text-[#107C41]"
                      >
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(route)}
                    className="w-full text-left pt-2 border-t border-[#E2E8F0] space-y-1 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#107C41] rounded"
                  >
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Hisoblangan:</span>
                      <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(b.accrued_uzs)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Berilgan:</span>
                      <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(b.paid_uzs)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Qarz:</span>
                      <span className={`font-semibold tabular-nums ${debt > 0 ? "text-[#B91C1C]" : "text-slate-600"}`}>
                        {formatMoney(b.debt_uzs)}
                      </span>
                    </div>
                  </button>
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

      {/* Construction Materials Summary Cards */}
      {(dashTab === "materials" || dashTab === "all") && materialCards.length > 0 && (
        <section className="surface-card">
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <h2 className="font-bold text-[13px] text-slate-900">
              Qurilish mahsulotlari hisob-kitobi (UZS)
            </h2>
            <button
              type="button"
              onClick={() => navigate("/materials")}
              className="text-[11.5px] font-semibold text-[#107C41] hover:underline"
            >
              Barchasini ko&apos;rish →
            </button>
          </div>
          <MaterialCardsGrid items={materialCards} />
        </section>
      )}

      {/* Full-Width Project Comparison Table (0 horizontal clipping on desktop) */}
      {(dashTab === "projects" || dashTab === "all") && (
      <section className="surface-card">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <h2 className="font-bold text-[13px] text-slate-900">Loyihalar solishtirma jadvali (UZS)</h2>
          <span className="text-[11px] text-slate-600">Filtrlash uchun loyiha nomini bosing</span>
        </div>
        <div className="overflow-x-auto">
          <table className="excel-table">
            <thead>
              <tr>
                <th>Kod</th>
                <th>Loyiha nomi</th>
                <th className="text-right">Byudjet</th>
                <th className="text-right">Yig&apos;ilgan pul</th>
                <th className="text-right">Jami xarajat</th>
                <th className="text-right">Jami qarz</th>
                <th className="text-right">Sof qoldiq</th>
              </tr>
            </thead>
            <tbody>
              {(data?.project_comparison ?? []).map((p) => {
                const net = Number(p.net_balance_uzs);
                return (
                  <tr key={p.id}>
                    <td className="font-mono text-[12px] text-slate-600">{p.code}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setSelectedProjectId(selectedProjectId === p.id ? null : p.id)}
                        className="inline-flex items-center min-h-[28px] py-0.5 font-semibold text-slate-900 hover:text-[#107C41] hover:underline text-left"
                      >
                        {p.name}
                      </button>
                    </td>
                    <td className="num-cell">{formatMoney(p.budget_limit)}</td>
                    <td className="num-cell text-[#15803D] font-medium">{formatMoney(p.total_revenue_uzs)}</td>
                    <td className="num-cell">{formatMoney(p.total_expense_uzs)}</td>
                    <td className="num-cell text-[#B91C1C] font-medium">{formatMoney(p.total_debt_uzs)}</td>
                    <td className={`num-cell font-bold ${net >= 0 ? "text-[#15803D]" : "text-[#B91C1C]"}`}>
                      {formatMoney(p.net_balance_uzs)}
                    </td>
                  </tr>
                );
              })}
              {(data?.project_comparison?.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={7} className="text-center text-slate-600 py-4">
                    Loyihalar topilmadi
                  </td>
                </tr>
              )}
            </tbody>
            {data && data.project_comparison.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={2}>JAMI:</td>
                  <td className="num-cell">
                    {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.budget_limit), 0))}
                  </td>
                  <td className="num-cell text-[#15803D]">
                    {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.total_revenue_uzs), 0))}
                  </td>
                  <td className="num-cell">
                    {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.total_expense_uzs), 0))}
                  </td>
                  <td className="num-cell text-[#B91C1C]">
                    {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.total_debt_uzs), 0))}
                  </td>
                  <td className="num-cell">
                    {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.net_balance_uzs), 0))}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
      )}

      <FormaModal
        open={Boolean(editingBrigade)}
        title="Brigada nomini o'zgartirish"
        onClose={() => {
          setEditingBrigade(null);
          setBrigadeErr("");
        }}
        maxWidthClass="max-w-md"
      >
        {editingBrigade && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editingBrigade.name.trim()) {
                setBrigadeErr("Brigada nomini kiriting.");
                return;
              }
              renameBrigadeMutation.mutate({
                id: editingBrigade.id,
                project: editingBrigade.project ? Number(editingBrigade.project) : null,
                name: editingBrigade.name.trim(),
                leader_name: editingBrigade.leader_name.trim(),
                phone: editingBrigade.phone.trim(),
                specialty: editingBrigade.specialty.trim(),
              });
            }}
            className="p-4 space-y-3"
          >
            {brigadeErr && (
              <div className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                {brigadeErr}
              </div>
            )}
            <div>
              <label htmlFor="dash-br-proj" className="block text-[12px] font-medium text-slate-700 mb-1">
                Loyiha
              </label>
              <select
                id="dash-br-proj"
                value={editingBrigade.project}
                onChange={(e) => setEditingBrigade((prev) => (prev ? { ...prev, project: e.target.value } : prev))}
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
              <label htmlFor="dash-br-name" className="block text-[12px] font-medium text-slate-700 mb-1">
                Brigada nomi *
              </label>
              <input
                id="dash-br-name"
                type="text"
                required
                value={editingBrigade.name}
                onChange={(e) => setEditingBrigade((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="dash-br-leader" className="block text-[12px] font-medium text-slate-700 mb-1">
                Brigadir / Usta boshi
              </label>
              <input
                id="dash-br-leader"
                type="text"
                value={editingBrigade.leader_name}
                onChange={(e) => setEditingBrigade((prev) => (prev ? { ...prev, leader_name: e.target.value } : prev))}
                className="excel-input w-full"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="dash-br-spec" className="block text-[12px] font-medium text-slate-700 mb-1">
                  Yo&apos;nalishi
                </label>
                <input
                  id="dash-br-spec"
                  type="text"
                  value={editingBrigade.specialty}
                  onChange={(e) => setEditingBrigade((prev) => (prev ? { ...prev, specialty: e.target.value } : prev))}
                  className="excel-input w-full"
                />
              </div>
              <div>
                <label htmlFor="dash-br-phone" className="block text-[12px] font-medium text-slate-700 mb-1">
                  Telefon
                </label>
                <input
                  id="dash-br-phone"
                  type="text"
                  value={editingBrigade.phone}
                  onChange={(e) => setEditingBrigade((prev) => (prev ? { ...prev, phone: e.target.value } : prev))}
                  className="excel-input w-full"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => {
                  setEditingBrigade(null);
                  setBrigadeErr("");
                }}
                className="excel-btn-secondary"
              >
                Bekor
              </button>
              <button type="submit" disabled={renameBrigadeMutation.isPending} className="excel-btn-primary">
                {renameBrigadeMutation.isPending ? "Saqlanmoqda..." : "Saqlash"}
              </button>
            </div>
          </form>
        )}
      </FormaModal>

      {canWrite && (
        <BrigadePayDebtModal
          target={payTarget}
          brigades={brigades}
          onClose={() => setPayTarget(null)}
        />
      )}
    </div>
  );
}
