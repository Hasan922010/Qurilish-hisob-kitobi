import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Download, FileText, Minus, Plus, Search, Trash2, UtensilsCrossed, Wallet } from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { CatalogSelect, QuickCatalogModal } from "../components/CatalogSelect";
import { DatePeriodPicker } from "../components/DatePeriodPicker";
import { FormaModal, useInsertHotkey } from "../components/ListShell";
import { NumericInput } from "../components/NumericInput";
import { PaginationBar } from "../components/PaginationBar";
import { SearchableSelect } from "../components/SearchableSelect";
import { SortableTh } from "../components/SortableTh";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { buildPeriod, periodFileSuffix, type PeriodValue } from "../utils/dateRange";
import { formatMoney, formatQty, paymentMethodLabel, todayISO } from "../utils/format";
import type {
  CategorySummaryResponse,
  ConstructionProject,
  Material,
  MaterialExpense,
  MaterialIncome,
  Paginated,
  PaymentMethod,
  Supplier,
  SupplierPayment,
} from "../types";

type FoodTab = "incomes" | "expenses" | "payments";

interface FoodIncomeRow {
  material: string;
  supplier: string;
  quantity: string;
  unit_price: string;
}

interface FoodExpenseRow {
  material: string;
  quantity: string;
}

const makeIncomeRow = (): FoodIncomeRow => ({ material: "", supplier: "", quantity: "", unit_price: "" });
const makeExpenseRow = (): FoodExpenseRow => ({ material: "", quantity: "" });

export function FoodPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);
  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";

  const [tab, setTab] = useState<FoodTab>("incomes");
  const [period, setPeriod] = useState<PeriodValue>(() => buildPeriod("all"));
  const [supplierId, setSupplierId] = useState("");
  const [selectedMaterialId, setSelectedMaterialId] = useState("");
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [ordering, setOrdering] = useState("");
  const [pageState, setPageState] = useState({ tab, project: selectedProjectId, page: 1 });
  const page = pageState.tab === tab && pageState.project === selectedProjectId ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ tab, project: selectedProjectId, page: next });

  const [createMatOpen, setCreateMatOpen] = useState(false);
  const [modalKind, setModalKind] = useState<null | "income" | "expense" | "payment">(null);
  const [modalErr, setModalErr] = useState("");
  const [cancelTarget, setCancelTarget] = useState<{ endpoint: string; title: string } | null>(null);
  const [cancelErr, setCancelErr] = useState("");

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 200 } })).data,
  });
  const { data: suppliersData } = useQuery<Paginated<Supplier>>({
    queryKey: ["suppliers"],
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/", { params: { page_size: 500 } })).data,
  });
  const { data: allMaterials } = useQuery<Material[]>({
    queryKey: ["materials"],
    queryFn: async () => (await apiClient.get("/warehouse/materials/")).data,
  });
  const { data: summary } = useQuery<CategorySummaryResponse>({
    queryKey: ["category-summary", "FOOD", selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get("/finance/category-summary/FOOD/", {
          params: selectedProjectId ? { project: selectedProjectId } : {},
        })
      ).data,
  });

  const projects = projectsData?.results ?? [];
  const suppliers = suppliersData?.results ?? [];
  const foodMats = (allMaterials ?? []).filter((m) => m.category_code === "FOOD");
  const defaultProj = selectedProjectId ? String(selectedProjectId) : projects[0] ? String(projects[0].id) : "";

  const [incHeader, setIncHeader] = useState({
    project: defaultProj,
    date: todayISO(),
    payment_method: "CASH" as PaymentMethod,
    paid_amount_uzs: "0",
    notes: "",
  });
  const [incRows, setIncRows] = useState<FoodIncomeRow[]>([makeIncomeRow()]);

  const [expHeader, setExpHeader] = useState({ project: defaultProj, date: todayISO(), notes: "" });
  const [expRows, setExpRows] = useState<FoodExpenseRow[]>([makeExpenseRow()]);

  const [payForm, setPayForm] = useState({
    project: defaultProj,
    supplier: "",
    material_income: null as number | null,
    payment_method: "CASH" as PaymentMethod,
    amount: "",
    date: todayISO(),
    notes: "",
  });

  const openIncomeModal = () => {
    setModalErr("");
    setIncHeader({
      project: defaultProj,
      date: todayISO(),
      payment_method: "CASH",
      paid_amount_uzs: "0",
      notes: "",
    });
    setIncRows([
      selectedMaterialId
        ? { material: selectedMaterialId, supplier: "", quantity: "", unit_price: "" }
        : makeIncomeRow(),
    ]);
    setModalKind("income");
  };

  const openExpenseModal = () => {
    setModalErr("");
    setExpHeader({ project: defaultProj, date: todayISO(), notes: "" });
    setExpRows([
      selectedMaterialId ? { material: selectedMaterialId, quantity: "" } : makeExpenseRow(),
    ]);
    setModalKind("expense");
  };

  const openPaymentModal = (inc?: MaterialIncome) => {
    setModalErr("");
    setPayForm({
      project: inc ? String(inc.project) : defaultProj,
      supplier: inc ? String(inc.supplier) : supplierId,
      material_income: inc ? inc.id : null,
      payment_method: "CASH",
      amount: inc && Number(inc.debt_uzs) > 0 ? String(Math.round(Number(inc.debt_uzs))) : "",
      date: todayISO(),
      notes: inc ? `${inc.material_name} uchun to'lov` : "Oziq-ovqat uchun to'lov",
    });
    setModalKind("payment");
  };

  useInsertHotkey(openIncomeModal, canWrite && modalKind === null);

  const dateFrom = period.dateFrom;
  const dateTo = period.dateTo;
  const exportParams = {
    report: "material",
    category: "FOOD",
    project: selectedProjectId,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
  };
  const suffix = periodFileSuffix(period);

  const baseParams = {
    page,
    category_code: "FOOD",
    material: selectedMaterialId || undefined,
    project: selectedProjectId || undefined,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    search: search.trim() || undefined,
    ordering: ordering || undefined,
    is_cancelled: showCancelled ? undefined : "false",
  };

  const { data: incomesData, isLoading: loadingIncomes, isError: incomesError, refetch: refetchIncomes } = useQuery<Paginated<MaterialIncome>>({
    queryKey: ["food-incomes", selectedMaterialId, selectedProjectId, dateFrom, dateTo, supplierId, search, ordering, showCancelled, page],
    queryFn: async () =>
      (await apiClient.get("/warehouse/incomes/", { params: { ...baseParams, supplier: supplierId || undefined } })).data,
    enabled: tab === "incomes",
  });

  const { data: expensesData, isLoading: loadingExpenses, isError: expensesError, refetch: refetchExpenses } = useQuery<Paginated<MaterialExpense>>({
    queryKey: ["food-expenses", selectedMaterialId, selectedProjectId, dateFrom, dateTo, search, ordering, showCancelled, page],
    queryFn: async () => (await apiClient.get("/warehouse/expenses/", { params: baseParams })).data,
    enabled: tab === "expenses",
  });

  const { data: paymentsData, isLoading: loadingPayments, isError: paymentsError, refetch: refetchPayments } = useQuery<Paginated<SupplierPayment>>({
    queryKey: ["food-payments", selectedProjectId, dateFrom, dateTo, supplierId, search, ordering, showCancelled, page],
    queryFn: async () =>
      (await apiClient.get("/finance/supplier-payments/", { params: { ...baseParams, supplier: supplierId || undefined } })).data,
    enabled: tab === "payments",
  });

  const refreshAll = () => queryClient.invalidateQueries();

  const saveIncomeMut = useMutation({
    mutationFn: async () => {
      const proj = Number(incHeader.project || defaultProj);
      const valid = incRows.filter((r) => r.material || r.supplier || r.quantity || r.unit_price);
      if (!proj) throw new Error("Loyihani tanlang.");
      if (valid.length === 0) throw new Error("Kamida bitta mahsulot qatorini kiriting.");
      for (let i = 0; i < valid.length; i++) {
        const r = valid[i];
        if (!r.material) throw new Error(`${i + 1}-qator: Mahsulotni tanlang.`);
        if (!r.supplier) throw new Error(`${i + 1}-qator: Yetkazib beruvchini tanlang.`);
        if (!(Number(r.quantity) > 0)) throw new Error(`${i + 1}-qator: Miqdorni kiriting.`);
        if (!(Number(r.unit_price) >= 0) || r.unit_price === "") throw new Error(`${i + 1}-qator: Narxni kiriting.`);
      }
      return apiClient.post("/warehouse/incomes/batch/", {
        project: proj,
        date: incHeader.date,
        currency: "UZS",
        exchange_rate: "1.00",
        payment_method: incHeader.payment_method,
        paid_amount_uzs: incHeader.paid_amount_uzs || "0",
        notes: incHeader.notes,
        items: valid.map((r) => ({
          material: Number(r.material),
          supplier: Number(r.supplier),
          quantity: r.quantity,
          unit_price: r.unit_price,
        })),
      });
    },
    onSuccess: () => {
      addToast("success", "Oziq-ovqat kirimi saqlandi!");
      setModalKind(null);
      refreshAll();
    },
    onError: (e) =>
      setModalErr(e instanceof Error && !("response" in e) ? e.message : extractErrorMessage(e)),
  });

  const saveExpenseMut = useMutation({
    mutationFn: async () => {
      const proj = Number(expHeader.project || defaultProj);
      const valid = expRows.filter((r) => r.material || r.quantity);
      if (!proj) throw new Error("Loyihani tanlang.");
      if (valid.length === 0) throw new Error("Kamida bitta chiqim qatorini kiriting.");
      for (let i = 0; i < valid.length; i++) {
        const r = valid[i];
        if (!r.material) throw new Error(`${i + 1}-qator: Mahsulotni tanlang.`);
        if (!(Number(r.quantity) > 0)) throw new Error(`${i + 1}-qator: Miqdorni kiriting.`);
      }
      return apiClient.post("/warehouse/expenses/batch/", {
        project: proj,
        date: expHeader.date,
        notes: expHeader.notes,
        items: valid.map((r) => ({
          material: Number(r.material),
          quantity: r.quantity,
        })),
      });
    },
    onSuccess: () => {
      addToast("success", "Oziq-ovqat chiqimi (sarf) saqlandi!");
      setModalKind(null);
      refreshAll();
    },
    onError: (e) =>
      setModalErr(e instanceof Error && !("response" in e) ? e.message : extractErrorMessage(e)),
  });

  const savePayMut = useMutation({
    mutationFn: async () => {
      const proj = Number(payForm.project || defaultProj);
      if (!proj) throw new Error("Loyihani tanlang.");
      if (!payForm.supplier) throw new Error("Yetkazib beruvchini tanlang.");
      if (!(Number(payForm.amount) > 0)) throw new Error("To'lov summasini kiriting.");
      if (!summary?.category.id) throw new Error("Oziq-ovqat kategoriyasi yuklanmadi.");
      return apiClient.post("/finance/supplier-payments/", {
        project: proj,
        supplier: Number(payForm.supplier),
        category: summary.category.id,
        material_income: payForm.material_income,
        amount: payForm.amount,
        currency: "UZS",
        exchange_rate: "1.00",
        payment_method: payForm.payment_method,
        date: payForm.date,
        notes: payForm.notes,
      });
    },
    onSuccess: () => {
      addToast("success", "Oziq-ovqat to'lovi saqlandi!");
      setModalKind(null);
      refreshAll();
    },
    onError: (e) =>
      setModalErr(e instanceof Error && !("response" in e) ? e.message : extractErrorMessage(e)),
  });

  const cancelMut = useMutation({
    mutationFn: async ({ endpoint, reason }: { endpoint: string; reason: string }) =>
      apiClient.post(endpoint, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Yozuv bekor qilindi va qoldiqlar tiklandi.");
      setCancelTarget(null);
      setCancelErr("");
      refreshAll();
    },
    onError: (e) => setCancelErr(extractErrorMessage(e)),
  });

  const handleSort = (next: string) => {
    setPage(1);
    setOrdering(next);
  };

  const incomes = incomesData?.results ?? [];
  const expenses = expensesData?.results ?? [];
  const payments = paymentsData?.results ?? [];
  const incTotalSum = incRows.reduce((s, r) => s + Number(r.quantity || 0) * Number(r.unit_price || 0), 0);

  const projectOptions = projects.map((p) => ({ value: String(p.id), label: p.name, keywords: p.code }));
  const foodMatOptions = foodMats.map((m) => ({ value: String(m.id), label: `${m.name} (${m.unit})` }));
  const supplierOptions = suppliers.map((s) => ({ value: String(s.id), label: s.name, keywords: s.phone }));
  const stockByMatId = new Map((summary?.products ?? []).map((p) => [String(p.id), p]));

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="surface-card p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[16.5px] font-bold text-slate-900">
              Oziq-ovqat — Kirim, Chiqim va To&apos;lovlar
            </h1>
            <p className="text-[11.5px] text-slate-600">
              Mahsulotlar qoldig&apos;i, oddiy kirim-chiqim jadvali va yetkazib beruvchilarga to&apos;lovlar
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canWrite && (
              <>
                <button type="button" onClick={() => setCreateMatOpen(true)} className="excel-btn-secondary">
                  <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                  <span>Yangi mahsulot</span>
                </button>
                <button type="button" onClick={openIncomeModal} className="excel-btn-primary">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Kirim</span>
                </button>
                <button
                  type="button"
                  onClick={openExpenseModal}
                  className="excel-btn-secondary text-[#B91C1C] border-red-200 hover:bg-red-50"
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Chiqim</span>
                </button>
                <button type="button" onClick={() => openPaymentModal()} className="excel-btn-secondary">
                  <Wallet className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                  <span>To&apos;lov qilish</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => downloadReport("excel", exportParams, `oziq_ovqat_${suffix}.xlsx`)}
              className="excel-btn-secondary"
            >
              <Download className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => downloadReport("pdf", exportParams, `oziq_ovqat_${suffix}.pdf`)}
              className="excel-btn-secondary"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0]">
          <DatePeriodPicker
            value={period}
            onChange={(next) => {
              setPage(1);
              setPeriod(next);
            }}
            onExportExcel={() => downloadReport("excel", exportParams, `oziq_ovqat_${suffix}.xlsx`)}
            onExportPdf={() => downloadReport("pdf", exportParams, `oziq_ovqat_${suffix}.pdf`)}
          />
          <div className="w-[200px]">
            <SearchableSelect
              id="food-sup-filter"
              ariaLabel="Yetkazib beruvchi"
              variant="form"
              value={supplierId}
              onChange={(v) => {
                setPage(1);
                setSupplierId(v);
              }}
              emptyLabel="Barcha yetkazib beruvchilar"
              options={supplierOptions}
              searchPlaceholder="Yetkazib beruvchi..."
            />
          </div>
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              type="text"
              aria-label="Mahsulot yoki izoh qidirish"
              placeholder="Mahsulot, yetkazib beruvchi, izoh..."
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              className="excel-input text-[12px] pl-8 w-full"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => {
                setPage(1);
                setShowCancelled(e.target.checked);
              }}
            />
            <span>Bekor qilinganlar</span>
          </label>
        </div>
      </div>

      {/* 4 Totals */}
      <div className="surface-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0]">
        <div className="p-2.5">
          <div className="text-[11px] text-slate-500 uppercase">Jami kirim</div>
          <div className="text-[15px] font-bold text-slate-900 tabular-nums mt-0.5">
            {formatMoney(summary?.total_cost_uzs)}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-slate-500 uppercase">To&apos;langan (UZS)</div>
          <div className="text-[15px] font-bold text-[#15803D] tabular-nums mt-0.5">
            {formatMoney(summary?.paid_uzs)}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-slate-500 uppercase">
            {Number(summary?.debt_uzs ?? 0) < 0 ? "Avans (Oldindan to'lov)" : "Qarz (UZS)"}
          </div>
          <div
            className={`text-[15px] font-bold tabular-nums mt-0.5 ${
              Number(summary?.debt_uzs ?? 0) > 0
                ? "text-[#B91C1C]"
                : Number(summary?.debt_uzs ?? 0) < 0
                ? "text-[#107C41]"
                : "text-slate-700"
            }`}
          >
            {formatMoney(Math.abs(Number(summary?.debt_uzs ?? 0)))}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-slate-500 uppercase">Mahsulot turlari</div>
          <div className="text-[15px] font-bold text-[#107C41] tabular-nums mt-0.5">
            {summary?.products?.length ?? 0} ta
          </div>
        </div>
      </div>

      {/* Per-Product Cards */}
      <section className="surface-card">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-[13px] text-slate-900">
            Har bir mahsulot hisob-kitobi ({summary?.products?.length ?? 0} ta)
          </h2>
          <div className="flex items-center gap-2 text-[11px] text-slate-600">
            {selectedMaterialId && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMaterialId("");
                  setPage(1);
                }}
                className="text-[#107C41] font-semibold hover:underline"
              >
                Filtrni tozalash (Barcha mahsulotlar)
              </button>
            )}
            <span>Jadvalni filtrlash uchun mahsulot kartasini bosing</span>
          </div>
        </div>
        {!summary?.products || summary.products.length === 0 ? (
          <div className="p-6 text-center text-[12.5px] text-slate-600 space-y-2">
            <p>Hozircha oziq-ovqat mahsulotlari kiritilmagan.</p>
            {canWrite && (
              <button type="button" onClick={() => setCreateMatOpen(true)} className="excel-btn-primary">
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Birinchi oziq-ovqat mahsulotini qo&apos;shish</span>
              </button>
            )}
          </div>
        ) : (
          <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {summary.products.map((prod) => {
              const isSelected = selectedMaterialId === String(prod.id);
              return (
                <button
                  key={prod.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setPage(1);
                    setSelectedMaterialId((prev) => (prev === String(prod.id) ? "" : String(prod.id)));
                  }}
                  className={`text-left rounded-[6px] border p-3 transition-colors flex flex-col justify-between gap-2 ${
                    isSelected
                      ? "border-[#107C41] bg-[#ECFDF5]/60 ring-2 ring-[#107C41]"
                      : "border-[#E2E8F0] bg-white hover:border-[#107C41]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-[5px] bg-[#ECFDF5] text-[#107C41] flex items-center justify-center shrink-0">
                        <UtensilsCrossed className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-[13px] text-slate-900 truncate">{prod.name}</div>
                        <div className="text-[11px] text-slate-600">Birlik: {prod.unit}</div>
                      </div>
                    </div>
                    {isSelected && (
                      <span className="px-1.5 py-0.5 rounded bg-[#107C41] text-white text-[10px] font-semibold">
                        Tanlangan
                      </span>
                    )}
                  </div>
                  <div className="pt-2 border-t border-[#E2E8F0] space-y-1 text-[12px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Kirim:</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatQty(prod.brought_quantity)} {prod.unit}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Chiqim:</span>
                      <span className="font-semibold text-[#B91C1C] tabular-nums">
                        {formatQty(prod.used_quantity)} {prod.unit}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Qoldiq:</span>
                      <span className="font-bold text-[#107C41] tabular-nums">
                        {formatQty(prod.remaining_quantity)} {prod.unit}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Jami summa:</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatMoney(prod.total_cost_uzs)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Simple 3 Tabs */}
      <div className="flex flex-wrap border-b border-[#D1D5DB] gap-1" role="tablist" aria-label="Oziq-ovqat bo'limlari">
        {(
          [
            ["incomes", "Kirimlar"],
            ["expenses", "Chiqimlar"],
            ["payments", "To'lovlar"],
          ] as [FoodTab, string][]
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k);
              setPage(1);
              setOrdering("");
            }}
            className={`px-3.5 py-1.5 text-[12px] font-semibold border border-b-0 ${
              tab === k
                ? "bg-[#107C41] text-white border-[#107C41]"
                : "bg-[#F3F4F6] text-gray-700 border-[#D1D5DB] hover:bg-gray-200"
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Simple Table */}
      {((tab === "incomes" && incomesError) || (tab === "expenses" && expensesError) || (tab === "payments" && paymentsError)) && (
        <div role="alert" className="surface-card border-red-300 bg-red-50 text-red-800 px-3.5 py-2.5 text-[13px] flex items-center justify-between gap-2">
          <span>Oziq-ovqat jadvalini yuklashda xatolik yuz berdi.</span>
          <button
            type="button"
            onClick={() => {
              if (tab === "incomes") refetchIncomes();
              else if (tab === "expenses") refetchExpenses();
              else refetchPayments();
            }}
            className="excel-btn-secondary text-[12px]"
          >
            Qayta yuklash
          </button>
        </div>
      )}
      <div className="surface-card overflow-x-auto">
        {tab === "incomes" && (
          <table className="excel-table">
            <thead>
              <tr>
                <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Mahsulot" field="material__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Yetkazib beruvchi" field="supplier__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Miqdori" field="quantity" ordering={ordering} onSort={handleSort} align="right" />
                <SortableTh label="Narxi (UZS)" field="unit_price" ordering={ordering} onSort={handleSort} align="right" />
                <SortableTh label="Summa (UZS)" field="total_price_uzs" ordering={ordering} onSort={handleSort} align="right" />
                <th className="text-right">To&apos;langan / Qarz</th>
                {canWrite && <th className="text-right">Amal</th>}
              </tr>
            </thead>
            <tbody>
              {loadingIncomes ? (
                <tr>
                  <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-slate-600">Yuklanmoqda...</td>
                </tr>
              ) : incomes.length === 0 ? (
                <tr>
                  <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-slate-600">
                    Kirimlar topilmadi
                  </td>
                </tr>
              ) : (
                incomes.map((inc) => {
                  const debt = Number(inc.debt_uzs);
                  return (
                    <tr key={inc.id} className={inc.is_cancelled ? "row-cancelled" : ""}>
                      <td className="tabular-nums whitespace-nowrap">{inc.date}</td>
                      <td>{inc.project_name}</td>
                      <td className="font-semibold text-slate-900">{inc.material_name}</td>
                      <td>{inc.supplier_name}</td>
                      <td className="num-cell whitespace-nowrap">
                        {formatQty(inc.quantity)} {inc.material_unit}
                      </td>
                      <td className="num-cell">
                        {formatMoney(Number(inc.unit_price) * (inc.currency === "USD" ? Number(inc.exchange_rate || 1) : 1))}
                      </td>
                      <td className="num-cell font-semibold text-slate-900">{formatMoney(inc.total_price_uzs)}</td>
                      <td className="text-right whitespace-nowrap text-[11.5px] tabular-nums">
                        <span className="text-[#15803D] font-semibold">{formatMoney(inc.total_paid_uzs)}</span>
                        {" / "}
                        <span className={debt > 0 ? "text-[#B91C1C] font-semibold" : debt < 0 ? "text-[#107C41] font-semibold" : "text-slate-500"}>
                          {debt < 0 ? `Avans: ${formatMoney(Math.abs(debt))}` : formatMoney(debt)}
                        </span>
                      </td>
                      {canWrite && (
                        <td className="text-right whitespace-nowrap">
                          {!inc.is_cancelled && (
                            <div className="inline-flex items-center gap-1">
                              {debt > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(inc)}
                                  className="inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] bg-emerald-50 hover:bg-emerald-100 rounded"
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
                                    endpoint: `/warehouse/incomes/${inc.id}/cancel/`,
                                    title: `${inc.material_name} kirimi`,
                                  });
                                }}
                                className="inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[11.5px] text-[#B91C1C] hover:bg-red-50 rounded"
                              >
                                <Ban className="w-3 h-3" aria-hidden="true" />
                                <span>Bekor</span>
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}

        {tab === "expenses" && (
          <table className="excel-table">
            <thead>
              <tr>
                <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Mahsulot" field="material__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Miqdori" field="quantity" ordering={ordering} onSort={handleSort} align="right" />
                <th className="text-right">Narxi (UZS)</th>
                <th className="text-right">Summa (UZS)</th>
                <th>Izoh</th>
                {canWrite && <th className="text-right">Amal</th>}
              </tr>
            </thead>
            <tbody>
              {loadingExpenses ? (
                <tr>
                  <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-600">Yuklanmoqda...</td>
                </tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-600">
                    Chiqimlar topilmadi
                  </td>
                </tr>
              ) : (
                expenses.map((exp) => (
                  <tr key={exp.id} className={exp.is_cancelled ? "row-cancelled" : ""}>
                    <td className="tabular-nums whitespace-nowrap">{exp.date}</td>
                    <td>{exp.project_name}</td>
                    <td className="font-semibold text-slate-900">{exp.material_name}</td>
                    <td className="num-cell whitespace-nowrap">
                      {formatQty(exp.quantity)} {exp.material_unit}
                    </td>
                    <td className="num-cell">{formatMoney(exp.unit_cost_snapshot)}</td>
                    <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(exp.total_cost_uzs)}</td>
                    <td className="text-slate-600">{exp.notes || "-"}</td>
                    {canWrite && (
                      <td className="text-right whitespace-nowrap">
                        {!exp.is_cancelled && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/warehouse/expenses/${exp.id}/cancel/`,
                                title: `${exp.material_name} chiqimi`,
                              });
                            }}
                            className="inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[11.5px] text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            <Ban className="w-3 h-3" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === "payments" && (
          <table className="excel-table">
            <thead>
              <tr>
                <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Yetkazib beruvchi" field="supplier__name" ordering={ordering} onSort={handleSort} />
                <th>Usul</th>
                <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                <th>Izoh</th>
                {canWrite && <th className="text-right">Amal</th>}
              </tr>
            </thead>
            <tbody>
              {loadingPayments ? (
                <tr>
                  <td colSpan={canWrite ? 7 : 6} className="text-center py-6 text-slate-600">Yuklanmoqda...</td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={canWrite ? 7 : 6} className="text-center py-6 text-slate-600">
                    To&apos;lovlar topilmadi
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className={p.is_cancelled ? "row-cancelled" : ""}>
                    <td className="tabular-nums whitespace-nowrap">{p.date}</td>
                    <td>{p.project_name}</td>
                    <td className="font-semibold text-slate-900">{p.supplier_name}</td>
                    <td>{paymentMethodLabel(p.payment_method)}</td>
                    <td className="num-cell font-semibold text-[#15803D]">{formatMoney(p.amount_uzs)}</td>
                    <td className="text-slate-600">{p.notes || "-"}</td>
                    {canWrite && (
                      <td className="text-right whitespace-nowrap">
                        {!p.is_cancelled && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/finance/supplier-payments/${p.id}/cancel/`,
                                title: `${p.supplier_name} to'lovi`,
                              });
                            }}
                            className="inline-flex items-center gap-1 min-h-[28px] px-2 py-0.5 text-[11.5px] text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            <Ban className="w-3 h-3" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>

      <PaginationBar
        page={page}
        totalCount={
          tab === "incomes" ? incomesData?.count ?? 0 : tab === "expenses" ? expensesData?.count ?? 0 : paymentsData?.count ?? 0
        }
        onPageChange={setPage}
      />

      {/* Simple Income Modal */}
      <FormaModal
        open={modalKind === "income"}
        maxWidthClass="max-w-4xl"
        title="Oziq-ovqat kirimi"
        onClose={() => setModalKind(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setModalErr("");
            saveIncomeMut.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-[#F8FAFC] p-2.5 rounded-[5px] border border-[#E2E8F0]">
            <div>
              <label htmlFor="food-inc-proj" className="block text-[11px] font-semibold text-slate-700 mb-1">Loyiha *</label>
              <CatalogSelect
                id="food-inc-proj"
                kind="project"
                ariaLabel="Loyiha"
                variant="form"
                value={incHeader.project || defaultProj}
                onChange={(v) => setIncHeader((p) => ({ ...p, project: v }))}
                options={projectOptions}
              />
            </div>
            <div>
              <label htmlFor="food-inc-date" className="block text-[11px] font-semibold text-slate-700 mb-1">Sana *</label>
              <input
                id="food-inc-date"
                type="date"
                required
                value={incHeader.date}
                onChange={(e) => setIncHeader((p) => ({ ...p, date: e.target.value }))}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="food-inc-method" className="block text-[11px] font-semibold text-slate-700 mb-1">To&apos;lov usuli</label>
              <select
                id="food-inc-method"
                value={incHeader.payment_method}
                onChange={(e) => setIncHeader((p) => ({ ...p, payment_method: e.target.value as PaymentMethod }))}
                className="excel-input w-full"
              >
                <option value="CASH">Naqd</option>
                <option value="BANK_TRANSFER">Shotdan</option>
              </select>
            </div>
            <div>
              <label htmlFor="food-inc-paid" className="block text-[11px] font-semibold text-slate-700 mb-1">To&apos;langan (UZS)</label>
              <div className="flex gap-1">
                <NumericInput
                  id="food-inc-paid"
                  aria-label="To'langan summa"
                  mode="currency"
                  min={0}
                  value={incHeader.paid_amount_uzs}
                  onValueChange={(v) => setIncHeader((p) => ({ ...p, paid_amount_uzs: v }))}
                  className="excel-input w-full text-right"
                />
                <button
                  type="button"
                  onClick={() => setIncHeader((p) => ({ ...p, paid_amount_uzs: String(Math.round(incTotalSum * 100) / 100) }))}
                  className="excel-btn-secondary px-2 text-[11px]"
                >
                  To&apos;liq
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#CBD5E1] rounded-[5px]">
            <table className="excel-table">
              <thead>
                <tr>
                  <th className="w-9 text-center">№</th>
                  <th className="min-w-[180px]">Mahsulot *</th>
                  <th className="min-w-[180px]">Yetkazib beruvchi *</th>
                  <th className="min-w-[110px] text-right">Miqdor *</th>
                  <th className="min-w-[130px] text-right">Narx (UZS) *</th>
                  <th className="min-w-[130px] text-right">Summa (UZS)</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {incRows.map((row, idx) => {
                  const rowSum = Number(row.quantity || 0) * Number(row.unit_price || 0);
                  return (
                    <tr key={idx}>
                      <td className="excel-row-num">{idx + 1}</td>
                      <td>
                        <CatalogSelect
                          kind="material"
                          defaultCategoryCode="FOOD"
                          ariaLabel={`Mahsulot (${idx + 1})`}
                          value={row.material}
                          onChange={(v) => setIncRows((prev) => prev.map((r, i) => (i === idx ? { ...r, material: v } : r)))}
                          options={foodMatOptions}
                          placeholder="Tanlang..."
                        />
                      </td>
                      <td>
                        <CatalogSelect
                          kind="supplier"
                          ariaLabel={`Yetkazib beruvchi (${idx + 1})`}
                          value={row.supplier}
                          onChange={(v) => setIncRows((prev) => prev.map((r, i) => (i === idx ? { ...r, supplier: v } : r)))}
                          options={supplierOptions}
                          placeholder="Tanlang..."
                        />
                      </td>
                      <td>
                        <NumericInput
                          aria-label={`Miqdor (${idx + 1})`}
                          mode="quantity"
                          min={0}
                          placeholder="0"
                          value={row.quantity}
                          onValueChange={(v) => setIncRows((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))}
                          className="excel-cell-input text-right"
                        />
                      </td>
                      <td>
                        <NumericInput
                          aria-label={`Narx (${idx + 1})`}
                          mode="currency"
                          min={0}
                          placeholder="0"
                          value={row.unit_price}
                          onValueChange={(v) => setIncRows((prev) => prev.map((r, i) => (i === idx ? { ...r, unit_price: v } : r)))}
                          className="excel-cell-input text-right"
                        />
                      </td>
                      <td className="num-cell font-semibold bg-[#F8FAFC]">{formatMoney(rowSum)}</td>
                      <td className="text-center">
                        {incRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setIncRows((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label="Qatorni o'chirish"
                            className="p-1 text-slate-400 hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}>JAMI SUMMA:</td>
                  <td className="num-cell">{formatMoney(incTotalSum)}</td>
                  <td />
                </tr>
                <tr>
                  <td colSpan={7} className="text-[11px] font-semibold text-right bg-[#F8FAFC]">
                    {Number(incHeader.paid_amount_uzs || 0) > incTotalSum ? (
                      <span className="text-[#107C41]">
                        Avans: {formatMoney(Number(incHeader.paid_amount_uzs || 0) - incTotalSum)}
                      </span>
                    ) : (
                      <span className="text-[#B91C1C]">
                        Qarz: {formatMoney(Math.max(0, incTotalSum - Number(incHeader.paid_amount_uzs || 0)))}
                      </span>
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <input
            id="food-inc-notes"
            type="text"
            aria-label="Izoh"
            placeholder="Izoh (ixtiyoriy)..."
            value={incHeader.notes}
            onChange={(e) => setIncHeader((p) => ({ ...p, notes: e.target.value }))}
            className="excel-input w-full"
          />

          {modalErr && <div role="alert" className="text-[12px] text-[#B91C1C] bg-red-50 border border-red-200 rounded px-2.5 py-1.5">{modalErr}</div>}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setIncRows((prev) => [...prev, makeIncomeRow()])}
              className="excel-btn-secondary"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Qator qo&apos;shish</span>
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setModalKind(null)} className="excel-btn-secondary">
                Bekor
              </button>
              <button type="submit" disabled={saveIncomeMut.isPending} className="excel-btn-primary">
                {saveIncomeMut.isPending ? "Saqlanmoqda..." : "Saqlash"}
              </button>
            </div>
          </div>
        </form>
      </FormaModal>

      {/* Simple Expense Modal */}
      <FormaModal
        open={modalKind === "expense"}
        maxWidthClass="max-w-3xl"
        title="Oziq-ovqat chiqimi (Sarf)"
        onClose={() => setModalKind(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setModalErr("");
            saveExpenseMut.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[#F8FAFC] p-2.5 rounded-[5px] border border-[#E2E8F0]">
            <div>
              <label htmlFor="food-exp-proj" className="block text-[11px] font-semibold text-slate-700 mb-1">Loyiha *</label>
              <CatalogSelect
                id="food-exp-proj"
                kind="project"
                ariaLabel="Loyiha"
                variant="form"
                value={expHeader.project || defaultProj}
                onChange={(v) => setExpHeader((p) => ({ ...p, project: v }))}
                options={projectOptions}
              />
            </div>
            <div>
              <label htmlFor="food-exp-date" className="block text-[11px] font-semibold text-slate-700 mb-1">Sana *</label>
              <input
                id="food-exp-date"
                type="date"
                required
                value={expHeader.date}
                onChange={(e) => setExpHeader((p) => ({ ...p, date: e.target.value }))}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="food-exp-notes" className="block text-[11px] font-semibold text-slate-700 mb-1">Izoh</label>
              <input
                id="food-exp-notes"
                type="text"
                placeholder="Oshxona sarfi..."
                value={expHeader.notes}
                onChange={(e) => setExpHeader((p) => ({ ...p, notes: e.target.value }))}
                className="excel-input w-full"
              />
            </div>
          </div>

          <div className="overflow-x-auto border border-[#CBD5E1] rounded-[5px]">
            <table className="excel-table">
              <thead>
                <tr>
                  <th className="w-9 text-center">№</th>
                  <th className="min-w-[220px]">Mahsulot *</th>
                  <th className="min-w-[120px] text-right">Omborda qoldiq</th>
                  <th className="min-w-[130px] text-right">Chiqim miqdori *</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {expRows.map((row, idx) => {
                  const stk = row.material ? stockByMatId.get(row.material) : undefined;
                  return (
                    <tr key={idx}>
                      <td className="excel-row-num">{idx + 1}</td>
                      <td>
                        <CatalogSelect
                          kind="material"
                          defaultCategoryCode="FOOD"
                          ariaLabel={`Mahsulot (${idx + 1})`}
                          value={row.material}
                          onChange={(v) => setExpRows((prev) => prev.map((r, i) => (i === idx ? { ...r, material: v } : r)))}
                          options={foodMatOptions}
                          placeholder="Tanlang..."
                        />
                      </td>
                      <td className="num-cell text-slate-600 bg-[#F8FAFC]">
                        {stk ? `${formatQty(stk.remaining_quantity)} ${stk.unit}` : "-"}
                      </td>
                      <td>
                        <NumericInput
                          aria-label={`Chiqim miqdori (${idx + 1})`}
                          mode="quantity"
                          min={0}
                          placeholder="0"
                          value={row.quantity}
                          onValueChange={(v) => setExpRows((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: v } : r)))}
                          className="excel-cell-input text-right"
                        />
                      </td>
                      <td className="text-center">
                        {expRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setExpRows((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label="Qatorni o'chirish"
                            className="p-1 text-slate-400 hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {modalErr && <div role="alert" className="text-[12px] text-[#B91C1C] bg-red-50 border border-red-200 rounded px-2.5 py-1.5">{modalErr}</div>}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setExpRows((prev) => [...prev, makeExpenseRow()])}
              className="excel-btn-secondary"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Qator qo&apos;shish</span>
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setModalKind(null)} className="excel-btn-secondary">
                Bekor
              </button>
              <button type="submit" disabled={saveExpenseMut.isPending} className="excel-btn-primary">
                {saveExpenseMut.isPending ? "Saqlanmoqda..." : "Saqlash"}
              </button>
            </div>
          </div>
        </form>
      </FormaModal>

      {/* Supplier Payment Modal for Food */}
      <FormaModal
        open={modalKind === "payment"}
        title="Oziq-ovqat uchun to'lov qilish"
        onClose={() => setModalKind(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setModalErr("");
            savePayMut.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="food-pay-proj" className="block text-[11.5px] font-semibold text-slate-700 mb-1">Loyiha *</label>
              <CatalogSelect
                id="food-pay-proj"
                kind="project"
                ariaLabel="Loyiha"
                variant="form"
                value={payForm.project || defaultProj}
                onChange={(v) => setPayForm((p) => ({ ...p, project: v }))}
                options={projectOptions}
              />
            </div>
            <div>
              <label htmlFor="food-pay-sup" className="block text-[11.5px] font-semibold text-slate-700 mb-1">Yetkazib beruvchi *</label>
              <CatalogSelect
                id="food-pay-sup"
                kind="supplier"
                ariaLabel="Yetkazib beruvchi"
                variant="form"
                value={payForm.supplier}
                onChange={(v) => setPayForm((p) => ({ ...p, supplier: v }))}
                options={supplierOptions}
              />
            </div>
            <div>
              <label htmlFor="food-pay-amt" className="block text-[11.5px] font-semibold text-slate-700 mb-1">Summa (UZS) *</label>
              <NumericInput
                id="food-pay-amt"
                aria-label="To'lov summasi"
                mode="currency"
                min={0}
                required
                value={payForm.amount}
                onValueChange={(v) => setPayForm((p) => ({ ...p, amount: v }))}
                className="excel-input w-full text-right"
              />
            </div>
            <div>
              <label htmlFor="food-pay-method" className="block text-[11.5px] font-semibold text-slate-700 mb-1">To&apos;lov usuli *</label>
              <select
                id="food-pay-method"
                value={payForm.payment_method}
                onChange={(e) => setPayForm((p) => ({ ...p, payment_method: e.target.value as PaymentMethod }))}
                className="excel-input w-full"
              >
                <option value="CASH">Naqd</option>
                <option value="BANK_TRANSFER">Shotdan</option>
              </select>
            </div>
            <div>
              <label htmlFor="food-pay-date" className="block text-[11.5px] font-semibold text-slate-700 mb-1">Sana *</label>
              <input
                id="food-pay-date"
                type="date"
                required
                value={payForm.date}
                onChange={(e) => setPayForm((p) => ({ ...p, date: e.target.value }))}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="food-pay-notes" className="block text-[11.5px] font-semibold text-slate-700 mb-1">Izoh</label>
              <input
                id="food-pay-notes"
                type="text"
                value={payForm.notes}
                onChange={(e) => setPayForm((p) => ({ ...p, notes: e.target.value }))}
                className="excel-input w-full"
              />
            </div>
          </div>

          {modalErr && <div role="alert" className="text-[12px] text-[#B91C1C] bg-red-50 border border-red-200 rounded px-2.5 py-1.5">{modalErr}</div>}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button type="button" onClick={() => setModalKind(null)} className="excel-btn-secondary">
              Bekor
            </button>
            <button type="submit" disabled={savePayMut.isPending} className="excel-btn-primary">
              {savePayMut.isPending ? "Saqlanmoqda..." : "To'lovni saqlash"}
            </button>
          </div>
        </form>
      </FormaModal>

      <QuickCatalogModal
        open={createMatOpen}
        kind="material"
        defaultCategoryCode="FOOD"
        onClose={() => setCreateMatOpen(false)}
        onCreated={() => refreshAll()}
      />

      <CancelModal
        open={Boolean(cancelTarget)}
        title={cancelTarget?.title ?? ""}
        loading={cancelMut.isPending}
        error={cancelErr}
        onClose={() => setCancelTarget(null)}
        onConfirm={(reason) => {
          if (cancelTarget) cancelMut.mutate({ endpoint: cancelTarget.endpoint, reason });
        }}
      />
    </div>
  );
}
