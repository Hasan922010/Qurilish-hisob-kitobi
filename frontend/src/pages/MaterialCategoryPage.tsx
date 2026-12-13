import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, ClipboardCheck, Download, FileText, Minus, Package, Plus, RotateCcw, Search, UtensilsCrossed } from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { QuickCatalogModal } from "../components/CatalogSelect";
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
  InventoryAudit,
  Material,
  MaterialCategory,
  MaterialExpense,
  MaterialIncome,
  MaterialReturn,
  MaterialTransfer,
  Paginated,
  Supplier,
  SupplierPayment,
} from "../types";

type SubTab = "incomes" | "expenses" | "transfers" | "payments" | "returns" | "audits";

export function MaterialCategoryPage({ lockedCode }: { lockedCode?: string } = {}) {
  const { code: paramCode = "BETON" } = useParams();
  const code = lockedCode ?? paramCode;
  const isFood = code === "FOOD";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);

  const [tab, setTab] = useState<SubTab>("incomes");
  const [period, setPeriod] = useState<PeriodValue>(() => buildPeriod("all"));
  const dateFrom = period.dateFrom;
  const dateTo = period.dateTo;
  const matExportParams = { report: "material", category: code, project: selectedProjectId, date_from: dateFrom, date_to: dateTo };
  const matSuffix = periodFileSuffix(period);
  const [supplierId, setSupplierId] = useState("");
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>("");
  const [createMatOpen, setCreateMatOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [ordering, setOrdering] = useState("");
  const [pageState, setPageState] = useState({ code, project: selectedProjectId, page: 1 });
  const page = pageState.code === code && pageState.project === selectedProjectId ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ code, project: selectedProjectId, page: next });

  const handleSort = (next: string) => {
    setPage(1);
    setOrdering(next);
  };

  const [cancelTarget, setCancelTarget] = useState<{
    endpoint: string;
    title: string;
  } | null>(null);
  const [cancelError, setCancelError] = useState("");
  const [returnOpen, setReturnOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [modalErr, setModalErr] = useState("");
  const [retForm, setRetForm] = useState({
    project: "",
    material: "",
    supplier: "",
    quantity: "",
    unit_price_uzs: "",
    refund_method: "DEBT_REDUCTION" as "DEBT_REDUCTION" | "CASH_REFUND" | "BANK_REFUND",
    date: todayISO(),
    notes: "",
  });
  const [auditForm, setAuditForm] = useState({
    project: "",
    material: "",
    actual_quantity: "",
    date: todayISO(),
    notes: "",
  });

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  useInsertHotkey(
    () =>
      navigate(
        `/operator-desk?tab=${
          tab === "expenses" ? "expense" : tab === "transfers" ? "transfer" : tab === "payments" ? "payment" : "income"
        }&category=${code}&mode=form`
      ),
    canWrite
  );

  const { data: summary } = useQuery<CategorySummaryResponse>({
    queryKey: ["category-summary", code, selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get(`/finance/category-summary/${code}/`, {
          params: selectedProjectId ? { project: selectedProjectId } : {},
        })
      ).data,
  });

  const { data: suppliersData } = useQuery<Paginated<Supplier>>({
    queryKey: ["suppliers"],
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/", { params: { page_size: 500 } })).data,
  });

  const { data: categories } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
  });

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 200 } })).data,
  });

  const { data: allMaterials } = useQuery<Material[]>({
    queryKey: ["materials"],
    queryFn: async () => (await apiClient.get("/warehouse/materials/")).data,
  });

  const categoryMaterials = (allMaterials ?? []).filter((m) => m.category_code === code);
  const projectList = projectsData?.results ?? [];

  const baseParams = {
    page,
    category_code: code,
    material: selectedMaterialId || undefined,
    project: selectedProjectId || undefined,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    search: search || undefined,
    ordering: ordering || undefined,
    is_cancelled: showCancelled ? undefined : "false",
  };

  const { data: incomesData, isLoading: loadingIncomes } = useQuery<Paginated<MaterialIncome>>({
    queryKey: ["material-incomes", code, selectedMaterialId, selectedProjectId, dateFrom, dateTo, supplierId, search, ordering, showCancelled, page],
    queryFn: async () =>
      (
        await apiClient.get("/warehouse/incomes/", {
          params: { ...baseParams, supplier: supplierId || undefined },
        })
      ).data,
    enabled: tab === "incomes",
  });

  const { data: expensesData } = useQuery<Paginated<MaterialExpense>>({
    queryKey: ["material-expenses", code, selectedMaterialId, selectedProjectId, dateFrom, dateTo, search, ordering, showCancelled, page],
    queryFn: async () => (await apiClient.get("/warehouse/expenses/", { params: baseParams })).data,
    enabled: tab === "expenses",
  });

  const { data: transfersData } = useQuery<Paginated<MaterialTransfer>>({
    queryKey: ["material-transfers", code, selectedMaterialId, selectedProjectId, dateFrom, dateTo, search, ordering, showCancelled, page],
    queryFn: async () =>
      (
        await apiClient.get("/warehouse/transfers/", {
          params: {
            page,
            category_code: code,
            material: selectedMaterialId || undefined,
            project: selectedProjectId || undefined,
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
            search: search || undefined,
            ordering: ordering || undefined,
            is_cancelled: showCancelled ? undefined : "false",
          },
        })
      ).data,
    enabled: tab === "transfers",
  });

  const { data: paymentsData } = useQuery<Paginated<SupplierPayment>>({
    queryKey: ["supplier-payments", code, selectedProjectId, dateFrom, dateTo, supplierId, search, ordering, showCancelled, page],
    queryFn: async () =>
      (
        await apiClient.get("/finance/supplier-payments/", {
          params: { ...baseParams, supplier: supplierId || undefined },
        })
      ).data,
    enabled: tab === "payments",
  });

  const { data: returnsData } = useQuery<Paginated<MaterialReturn>>({
    queryKey: ["material-returns", code, selectedProjectId, dateFrom, dateTo, search, showCancelled, page],
    queryFn: async () =>
      (
        await apiClient.get("/warehouse/returns/", {
          params: {
            page,
            project: selectedProjectId || undefined,
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
            search: search || undefined,
            is_cancelled: showCancelled ? undefined : "false",
          },
        })
      ).data,
    enabled: tab === "returns",
  });

  const { data: auditsData } = useQuery<Paginated<InventoryAudit>>({
    queryKey: ["inventory-audits", code, selectedProjectId, dateFrom, dateTo, search, showCancelled, page],
    queryFn: async () =>
      (
        await apiClient.get("/warehouse/audits/", {
          params: {
            page,
            project: selectedProjectId || undefined,
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
            search: search || undefined,
            is_cancelled: showCancelled ? undefined : "false",
          },
        })
      ).data,
    enabled: tab === "audits",
  });

  const createReturnMut = useMutation({
    mutationFn: async () =>
      apiClient.post("/warehouse/returns/", {
        ...retForm,
        project: Number(retForm.project || selectedProjectId || projectList[0]?.id),
        material: Number(retForm.material),
        supplier: Number(retForm.supplier),
        unit_price_uzs: retForm.unit_price_uzs || "0",
      }),
    onSuccess: () => {
      addToast("success", "Mahsulot qaytarish (Vozvrat) saqlandi!");
      setReturnOpen(false);
      setModalErr("");
      setTab("returns");
      queryClient.invalidateQueries();
    },
    onError: (err) => setModalErr(extractErrorMessage(err)),
  });

  const createAuditMut = useMutation({
    mutationFn: async () =>
      apiClient.post("/warehouse/audits/", {
        ...auditForm,
        project: Number(auditForm.project || selectedProjectId || projectList[0]?.id),
        material: Number(auditForm.material),
      }),
    onSuccess: () => {
      addToast("success", "Inventarizatsiya muvaffaqiyatli saqlandi!");
      setAuditOpen(false);
      setModalErr("");
      setTab("audits");
      queryClient.invalidateQueries();
    },
    onError: (err) => setModalErr(extractErrorMessage(err)),
  });

  const cancelMutation = useMutation({
    mutationFn: async ({ endpoint, reason }: { endpoint: string; reason: string }) =>
      apiClient.post(endpoint, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Yozuv muvaffaqiyatli bekor qilindi va qoldiqlar tiklandi.");
      setCancelTarget(null);
      setCancelError("");
      queryClient.invalidateQueries();
    },
    onError: (err) => setCancelError(extractErrorMessage(err)),
  });

  const incomes = incomesData?.results ?? [];
  const expenses = expensesData?.results ?? [];
  const transfers = transfersData?.results ?? [];
  const payments = paymentsData?.results ?? [];
  const returnsList = returnsData?.results ?? [];
  const auditsList = auditsData?.results ?? [];

  const activeIncomes = incomes.filter((i) => !i.is_cancelled);
  const sumQty = activeIncomes.reduce((acc, r) => acc + Number(r.quantity), 0);
  const sumMeters = activeIncomes.reduce((acc, r) => acc + Number(r.total_meters ?? 0), 0);
  const sumTotal = activeIncomes.reduce((acc, r) => acc + Number(r.total_price_uzs), 0);
  const sumPaid = activeIncomes.reduce((acc, r) => acc + Number(r.total_paid_uzs), 0);
  const sumDebt = activeIncomes.reduce((acc, r) => acc + Number(r.debt_uzs), 0);

  return (
    <div className="space-y-3">
      {/* Header + Excel Toolbar */}
      <div className="surface-card p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            {!lockedCode && (
              <button
                type="button"
                onClick={() => navigate("/materials")}
                className="excel-btn-secondary"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Qurilish mahsulotlari</span>
              </button>
            )}
            <div>
              <h1 className="text-[16px] font-bold text-gray-900">
                {isFood
                  ? "Oziq-ovqat — Kirim, Chiqim va Mahsulotlar Hisob-Kitobi"
                  : `${summary?.category.name ?? code} — Ombor va Hisob-Kitob Jadvali`}
              </h1>
              <p className="text-[11px] text-gray-600">
                O&apos;lchov birligi: <strong>{summary?.category.unit_label || "-"}</strong>
                {summary?.category.secondary_unit_label ? ` / ${summary.category.secondary_unit_label}` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {!lockedCode && (
              <select
                id="mat-category-switcher"
                name="category_switcher"
                aria-label="Boshqa material kategoriyasiga o'tish"
                value={code}
                onChange={(e) => {
                  setSelectedMaterialId("");
                  navigate(`/materials/${e.target.value}`);
                }}
                className="excel-input text-[12px]"
              >
                {(categories ?? [])
                  .filter((c) => c.code !== "FOOD")
                  .map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
              </select>
            )}
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={() => setCreateMatOpen(true)}
                  className="excel-btn-secondary"
                >
                  <Plus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                  <span>{isFood ? "Yangi mahsulot" : "Yangi tur"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/operator-desk?tab=income&category=${code}&mode=form`)}
                  className="excel-btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Yangi kirim</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/operator-desk?tab=expense&category=${code}&mode=form`)}
                  className="excel-btn-secondary text-[#B91C1C] border-red-200 hover:bg-red-50"
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Yangi chiqim</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalErr("");
                    setRetForm((f) => ({
                      ...f,
                      project: selectedProjectId ? String(selectedProjectId) : projectList[0] ? String(projectList[0].id) : "",
                      material: categoryMaterials[0] ? String(categoryMaterials[0].id) : "",
                    }));
                    setReturnOpen(true);
                  }}
                  className="excel-btn-secondary"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                  <span>Qaytarish (Vozvrat)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalErr("");
                    setAuditForm((f) => ({
                      ...f,
                      project: selectedProjectId ? String(selectedProjectId) : projectList[0] ? String(projectList[0].id) : "",
                      material: categoryMaterials[0] ? String(categoryMaterials[0].id) : "",
                    }));
                    setAuditOpen(true);
                  }}
                  className="excel-btn-secondary"
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                  <span>Inventarizatsiya</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => downloadReport("excel", matExportParams, `material_${code}_${matSuffix}.xlsx`)}
              className="excel-btn-secondary"
            >
              <Download className="w-3.5 h-3.5 text-[#107C41]" />
              <span>Excelga yuklash (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => downloadReport("pdf", matExportParams, `material_${code}_${matSuffix}.pdf`)}
              className="excel-btn-secondary"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        {/* Filters Row */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E7EB]">
          <DatePeriodPicker
            value={period}
            onChange={(next) => {
              setPage(1);
              setPeriod(next);
            }}
            onExportExcel={() => downloadReport("excel", matExportParams, `material_${code}_${matSuffix}.xlsx`)}
            onExportPdf={() => downloadReport("pdf", matExportParams, `material_${code}_${matSuffix}.pdf`)}
          />
          <div className="w-[210px]">
            <SearchableSelect
              id="mat-supplier-filter"
              ariaLabel="Yetkazib beruvchi filtri"
              variant="form"
              value={supplierId}
              onChange={(v) => {
                setPage(1);
                setSupplierId(v);
              }}
              emptyLabel="Barcha yetkazib beruvchilar"
              options={(suppliersData?.results ?? []).map((s) => ({
                value: String(s.id),
                label: s.name,
                keywords: s.phone,
              }))}
              searchPlaceholder="Yetkazib beruvchi..."
            />
          </div>
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              id="mat-search"
              name="search"
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              aria-label="Nakladnoy, material yoki izoh bo'yicha qidirish"
              placeholder="Nakladnoy, material, izoh qidirish..."
              className="excel-input text-[12px] pl-8 w-full"
            />
          </div>
          <label htmlFor="mat-show-cancelled" className="inline-flex items-center gap-1.5 text-[12px] text-gray-700 cursor-pointer">
            <input
              id="mat-show-cancelled"
              name="show_cancelled"
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => {
                setPage(1);
                setShowCancelled(e.target.checked);
              }}
            />
            <span>Bekor qilinganlarni ko&apos;rsatish</span>
          </label>
        </div>
      </div>

      {/* 4 Compact Summary Cells */}
      <div className="surface-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0]">
        <div className="p-2.5">
          <div className="text-[11px] text-gray-500 uppercase">Olib kelingan miqdor</div>
          <div className="text-[15px] font-bold text-gray-900 tabular-nums mt-0.5">
            {formatQty(summary?.brought_quantity)} {summary?.category.unit_label}
            {Number(summary?.brought_meters) > 0
              ? ` (${formatQty(summary?.brought_meters)} m)`
              : summary?.category.secondary_unit_label && Number(summary.brought_secondary) > 0
              ? ` (${formatQty(summary.brought_secondary)} ${summary.category.secondary_unit_label})`
              : ""}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-500 uppercase">Sarflangan / Ko&apos;chirilgan</div>
          <div className="text-[15px] font-bold text-gray-900 tabular-nums mt-0.5">
            {formatQty(summary?.used_quantity)} {summary?.category.unit_label}
            {Number(summary?.used_meters) > 0 ? ` (${formatQty(summary?.used_meters)} m)` : ""}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-500 uppercase">Omborda qolgan qoldiq</div>
          <div className="text-[15px] font-bold text-[#107C41] tabular-nums mt-0.5">
            {formatQty(summary?.remaining_quantity)} {summary?.category.unit_label}
            {Number(summary?.remaining_meters) > 0 ? ` (${formatQty(summary?.remaining_meters)} m)` : ""}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-500 uppercase">Berilgan pullar / Qarz (UZS)</div>
          <div className="text-[13px] font-bold tabular-nums mt-0.5 flex items-center justify-between gap-2">
            <span className="text-[#15803D]">{formatMoney(summary?.paid_uzs)}</span>
            <span className="text-gray-400">|</span>
            <span className="text-[#B91C1C]">{formatMoney(summary?.debt_uzs)}</span>
          </div>
          <div className="text-[10.5px] text-slate-500 mt-0.5">Alohida to&apos;lovlar bilan</div>
        </div>
      </div>

      {/* Per-Product Cards (Oziq-ovqat: every product shown as its own accounting card) */}
      {isFood && (
        <section className="surface-card">
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-[13px] text-slate-900">
              Oziq-ovqat mahsulotlari bo&apos;yicha hisob-kitob ({summary?.products?.length ?? 0} ta mahsulot)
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
                const ProductIcon = isFood ? UtensilsCrossed : Package;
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
                          <ProductIcon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-[13px] text-slate-900 truncate">{prod.name}</div>
                          <div className="text-[11px] text-slate-600 truncate">
                            Birlik: {prod.unit}
                            {prod.specs ? ` · ${prod.specs}` : ""}
                          </div>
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
                        <span className="text-slate-600">Kirim (Olib kelingan):</span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatQty(prod.brought_quantity)} {prod.unit}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-600">Chiqim (Sarf):</span>
                        <span className="font-semibold text-[#B91C1C] tabular-nums">
                          {formatQty(prod.used_quantity)} {prod.unit}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-600">Omborda qoldiq:</span>
                        <span className="font-bold text-[#107C41] tabular-nums">
                          {formatQty(prod.remaining_quantity)} {prod.unit}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-600">Jami xarid summasi:</span>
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
      )}

      {/* Excel Sub-Tabs */}
      <div className="flex flex-wrap border-b border-[#D1D5DB] gap-1" role="tablist" aria-label="Material bo'limlari">
        {(
          [
            ["incomes", "Kirimlar jadvali"],
            ["expenses", "Sarflar (Chiqim)"],
            ["transfers", "Obyektlararo ko'chirish"],
            ["payments", "Yetkazib beruvchiga to'lovlar"],
            ["returns", "Qaytarishlar (Vozvrat)"],
            ["audits", "Inventarizatsiya"],
          ] as [SubTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setPage(1);
              setOrdering("");
            }}
            className={`px-3 py-1.5 text-[12px] font-semibold border border-b-0 ${
              tab === key
                ? "bg-[#107C41] text-white border-[#107C41]"
                : "bg-[#F3F4F6] text-gray-700 border-[#D1D5DB] hover:bg-gray-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Excel Grid Table */}
      <div className="surface-card overflow-x-auto">
        {tab === "incomes" && (
          <table className="excel-table">
            <thead>
              <tr>
                <SortableTh label="Sana / Hujjat" field="date" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Yetkazib beruvchi" field="supplier__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Material / Miqdor" field="material__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Narx" field="unit_price" ordering={ordering} onSort={handleSort} align="right" />
                <SortableTh label="Jami (UZS)" field="total_price_uzs" ordering={ordering} onSort={handleSort} align="right" />
                <th className="text-right">To&apos;langan</th>
                <th className="text-right">Qarz</th>
                <th>Holati</th>
              </tr>
            </thead>
            <tbody>
              {loadingIncomes && (
                <tr>
                  <td colSpan={8} className="text-center py-6 text-slate-600">
                    Yuklanmoqda...
                  </td>
                </tr>
              )}
              {!loadingIncomes && incomes.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-6 text-slate-600">
                    Ma&apos;lumot topilmadi
                  </td>
                </tr>
              )}
              {incomes.map((row) => (
                <tr
                  key={row.id}
                  onDoubleClick={() =>
                    navigate(`/operator-desk?tab=income&${row.doc_group ? `doc_group=${row.doc_group}` : `doc=${row.id}`}`)
                  }
                  className={`cursor-pointer ${row.is_cancelled ? "opacity-55 line-through bg-red-50/40" : ""}`}
                >
                  <td className="whitespace-nowrap">
                    <div className="tabular-nums font-medium">{row.date}</div>
                    {row.doc_number && (
                      <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{row.doc_number}</div>
                    )}
                    {row.invoice_number && (
                      <div className="text-[11px] text-slate-600">№ {row.invoice_number}</div>
                    )}
                  </td>
                  <td>
                    <div className="font-medium">{row.supplier_name}</div>
                    {!selectedProjectId && (
                      <div className="text-[11px] text-slate-600">{row.project_name}</div>
                    )}
                  </td>
                  <td>
                    <div className="font-medium">{row.material_name}</div>
                    <div className="text-[12px] text-slate-700 tabular-nums">
                      <strong>{formatQty(row.quantity)}</strong> {row.material_unit}
                      {row.secondary_quantity && Number(row.secondary_quantity) > 0
                        ? ` (${formatQty(row.secondary_quantity)} ${row.material_secondary_unit})`
                        : ""}
                      {row.size_spec ? ` · ${row.size_spec}` : ""}
                      {row.total_meters && Number(row.total_meters) > 0 ? ` · ${formatQty(row.total_meters)} m` : ""}
                    </div>
                  </td>
                  <td className="num-cell">
                    {formatMoney(row.unit_price)} {row.currency}
                    {row.currency === "USD" && (
                      <div className="text-[10px] text-slate-600">Kurs: {formatMoney(row.exchange_rate)}</div>
                    )}
                  </td>
                  <td className="num-cell font-semibold">{formatMoney(row.total_price_uzs)}</td>
                  <td className="num-cell text-[#15803D]">
                    <div className="font-semibold">{formatMoney(row.total_paid_uzs)}</div>
                    <div className="text-[10px] text-slate-600">{paymentMethodLabel(row.payment_method)}</div>
                  </td>
                  <td className="num-cell text-[#B91C1C] font-semibold">{formatMoney(row.debt_uzs)}</td>
                  <td className="whitespace-nowrap">
                    {row.is_cancelled ? (
                      <span className="text-[#B91C1C] text-[11px] font-semibold" title={row.cancel_reason}>
                        Bekor qilingan
                      </span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-[#15803D] text-[11px] font-semibold">Faol</span>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelError("");
                              setCancelTarget({
                                endpoint: `/warehouse/incomes/${row.id}/cancel/`,
                                title: `Kirim #${row.id} (${row.material_name})`,
                              });
                            }}
                            className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 border border-transparent hover:border-red-200 rounded"
                            title="Bekor qilish"
                          >
                            <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>SAHIFA JAMI (faol):</td>
                <td className="tabular-nums font-bold">
                  {formatQty(sumQty)} {summary?.category.unit_label}
                  {sumMeters > 0 ? ` · ${formatQty(sumMeters)} m` : ""}
                </td>
                <td />
                <td className="num-cell">{formatMoney(sumTotal)}</td>
                <td className="num-cell text-[#15803D]">{formatMoney(sumPaid)}</td>
                <td className="num-cell text-[#B91C1C]">{formatMoney(sumDebt)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        )}

        {tab === "expenses" && (
          <table className="excel-table">
            <thead>
              <tr>
                <th>№</th>
                <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Material" field="material__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Sarflangan miqdor" field="quantity" ordering={ordering} onSort={handleSort} align="right" />
                <SortableTh label="Tannarx (UZS)" field="total_cost_uzs" ordering={ordering} onSort={handleSort} align="right" />
                <th>Blok / Qavat</th>
                <th>Izoh</th>
                <th>Holati</th>
                {canWrite && <th>Amal</th>}
              </tr>
            </thead>
            <tbody>
              {expenses.map((row, idx) => (
                <tr
                  key={row.id}
                  onDoubleClick={() =>
                    navigate(`/operator-desk?tab=expense&${row.doc_group ? `doc_group=${row.doc_group}` : `doc=${row.id}`}`)
                  }
                  className={`cursor-pointer ${row.is_cancelled ? "opacity-55 line-through bg-red-50/40" : ""}`}
                >
                  <td>{idx + 1}</td>
                  <td className="tabular-nums">
                    {row.date}
                    {row.doc_number && (
                      <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{row.doc_number}</div>
                    )}
                  </td>
                  <td>{row.project_name}</td>
                  <td className="font-medium">{row.material_name}</td>
                  <td className="num-cell">
                    {formatQty(row.quantity)} {row.material_unit}
                    {row.secondary_quantity && Number(row.secondary_quantity) > 0 && row.material_secondary_unit
                      ? ` (${formatQty(row.secondary_quantity)} ${row.material_secondary_unit})`
                      : ""}
                  </td>
                  <td className="num-cell">{formatMoney(row.total_cost_uzs)}</td>
                  <td>{row.block_or_floor || "-"}</td>
                  <td className="text-[12px] text-gray-600">{row.notes}</td>
                  <td>{row.is_cancelled ? "Bekor" : "Faol"}</td>
                  {canWrite && (
                    <td>
                      {!row.is_cancelled && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError("");
                            setCancelTarget({
                              endpoint: `/warehouse/expenses/${row.id}/cancel/`,
                              title: `Sarf #${row.id} (${row.material_name})`,
                            });
                          }}
                          className="inline-flex items-center min-h-[28px] px-2 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50"
                        >
                          Bekor
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 10 : 9} className="text-center py-6 text-gray-500">
                    Sarf yozuvlari yo&apos;q
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>SAHIFA JAMI SARF:</td>
                <td className="num-cell">
                  {formatQty(expenses.filter((e) => !e.is_cancelled).reduce((a, b) => a + Number(b.quantity), 0))}
                </td>
                <td className="num-cell">
                  {formatMoney(expenses.filter((e) => !e.is_cancelled).reduce((a, b) => a + Number(b.total_cost_uzs), 0))}
                </td>
                <td colSpan={canWrite ? 4 : 3} />
              </tr>
            </tfoot>
          </table>
        )}

        {tab === "transfers" && (
          <table className="excel-table">
            <thead>
              <tr>
                <th>№</th>
                <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Qayerdan" field="from_project__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Qayerga" field="to_project__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Material" field="material__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Miqdor" field="quantity" ordering={ordering} onSort={handleSort} align="right" />
                <th>Izoh</th>
                <th>Holati</th>
                {canWrite && <th>Amal</th>}
              </tr>
            </thead>
            <tbody>
              {transfers.map((row, idx) => (
                <tr
                  key={row.id}
                  onDoubleClick={() =>
                    navigate(`/operator-desk?tab=transfer&${row.doc_group ? `doc_group=${row.doc_group}` : `doc=${row.id}`}`)
                  }
                  className={`cursor-pointer ${row.is_cancelled ? "opacity-55 line-through bg-red-50/40" : ""}`}
                >
                  <td>{idx + 1}</td>
                  <td className="tabular-nums">
                    {row.date}
                    {row.doc_number && (
                      <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{row.doc_number}</div>
                    )}
                  </td>
                  <td>{row.from_project_name}</td>
                  <td className="font-medium text-[#107C41]">{row.to_project_name}</td>
                  <td>{row.material_name}</td>
                  <td className="num-cell">
                    {formatQty(row.quantity)} {row.material_unit}
                    {row.secondary_quantity && Number(row.secondary_quantity) > 0 && row.material_secondary_unit
                      ? ` (${formatQty(row.secondary_quantity)} ${row.material_secondary_unit})`
                      : ""}
                  </td>
                  <td>{row.notes}</td>
                  <td>{row.is_cancelled ? "Bekor" : "Faol"}</td>
                  {canWrite && (
                    <td>
                      {!row.is_cancelled && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError("");
                            setCancelTarget({
                              endpoint: `/warehouse/transfers/${row.id}/cancel/`,
                              title: `Ko'chirish #${row.id} (${row.material_name})`,
                            });
                          }}
                          className="inline-flex items-center min-h-[28px] px-2 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50"
                        >
                          Bekor
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {transfers.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-gray-500">
                    Ko&apos;chirishlar topilmadi
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>SAHIFA JAMI KO&apos;CHIRILGAN:</td>
                <td className="num-cell">
                  {formatQty(transfers.filter((t) => !t.is_cancelled).reduce((a, b) => a + Number(b.quantity), 0))}
                </td>
                <td colSpan={canWrite ? 3 : 2} />
              </tr>
            </tfoot>
          </table>
        )}

        {tab === "payments" && (
          <table className="excel-table">
            <thead>
              <tr>
                <th>№</th>
                <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                <SortableTh label="Yetkazib beruvchi" field="supplier__name" ordering={ordering} onSort={handleSort} />
                <th>Usul</th>
                <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                <th>Izoh</th>
                <th>Holati</th>
                {canWrite && <th>Amal</th>}
              </tr>
            </thead>
            <tbody>
              {payments.map((row, idx) => (
                <tr
                  key={row.id}
                  onDoubleClick={() =>
                    navigate(`/operator-desk?tab=payment&${row.doc_group ? `doc_group=${row.doc_group}` : `doc=${row.id}`}`)
                  }
                  className={`cursor-pointer ${row.is_cancelled ? "opacity-55 line-through bg-red-50/40" : ""}`}
                >
                  <td>{idx + 1}</td>
                  <td className="tabular-nums">
                    {row.date}
                    {row.doc_number && (
                      <div className="font-mono text-[10.5px] text-[#0B5C2F] font-semibold">{row.doc_number}</div>
                    )}
                  </td>
                  <td>{row.project_name}</td>
                  <td className="font-medium">{row.supplier_name}</td>
                  <td>{paymentMethodLabel(row.payment_method)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">{formatMoney(row.amount_uzs)}</td>
                  <td>{row.notes}</td>
                  <td>{row.is_cancelled ? "Bekor" : "Faol"}</td>
                  {canWrite && (
                    <td>
                      {!row.is_cancelled && !row.material_income && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError("");
                            setCancelTarget({
                              endpoint: `/finance/supplier-payments/${row.id}/cancel/`,
                              title: `To'lov #${row.id} (${row.supplier_name})`,
                            });
                          }}
                          className="inline-flex items-center min-h-[28px] px-2 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50"
                        >
                          Bekor
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {payments.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-gray-500">
                    To&apos;lovlar topilmadi
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>SAHIFA JAMI TO&apos;LANGAN:</td>
                <td className="num-cell text-[#15803D]">
                  {formatMoney(payments.filter((p) => !p.is_cancelled).reduce((a, b) => a + Number(b.amount_uzs), 0))}
                </td>
                <td colSpan={canWrite ? 3 : 2} />
              </tr>
            </tfoot>
          </table>
        )}

        {tab === "returns" && (
          <table className="excel-table">
            <thead>
              <tr>
                <th>Sana</th>
                <th>Loyiha</th>
                <th>Material</th>
                <th>Yetkazib beruvchi</th>
                <th className="text-right">Miqdor</th>
                <th className="text-right">Summa (UZS)</th>
                <th>Qaytarish usuli</th>
                <th>Izoh</th>
                {canWrite && <th>Amal</th>}
              </tr>
            </thead>
            <tbody>
              {returnsList.map((r) => (
                <tr key={r.id} className={r.is_cancelled ? "row-cancelled" : ""}>
                  <td className="whitespace-nowrap">{r.date}</td>
                  <td>{r.project_name}</td>
                  <td className="font-medium">{r.material_name}</td>
                  <td>{r.supplier_name}</td>
                  <td className="num-cell">
                    {formatQty(r.quantity)} {r.material_unit}
                  </td>
                  <td className="num-cell font-semibold">{formatMoney(r.total_uzs)}</td>
                  <td className="text-[11.5px]">
                    {r.refund_method === "CASH_REFUND"
                      ? "Kassaga naqd"
                      : r.refund_method === "BANK_REFUND"
                      ? "Shotga"
                      : "Qarzdan ayirish"}
                  </td>
                  <td className="text-[11.5px] text-slate-600">{r.notes || "-"}</td>
                  {canWrite && (
                    <td>
                      {r.is_cancelled ? (
                        <span className="text-[11px] text-[#B91C1C]">Bekor</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError("");
                            setCancelTarget({
                              endpoint: `/warehouse/returns/${r.id}/cancel/`,
                              title: `Qaytarish #${r.id}`,
                            });
                          }}
                          className="text-[11px] text-[#B91C1C] hover:underline"
                        >
                          Bekor
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {returnsList.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-gray-500">
                    Qaytarish yozuvlari topilmadi
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {tab === "audits" && (
          <table className="excel-table">
            <thead>
              <tr>
                <th>Sana</th>
                <th>Loyiha</th>
                <th>Material</th>
                <th className="text-right">Tizim qoldig&apos;i</th>
                <th className="text-right">Haqiqiy sanoq</th>
                <th className="text-right">Farq</th>
                <th className="text-right">Summa farqi (UZS)</th>
                <th>Izoh</th>
                {canWrite && <th>Amal</th>}
              </tr>
            </thead>
            <tbody>
              {auditsList.map((a) => (
                <tr key={a.id} className={a.is_cancelled ? "row-cancelled" : ""}>
                  <td className="whitespace-nowrap">{a.date}</td>
                  <td>{a.project_name}</td>
                  <td className="font-medium">{a.material_name}</td>
                  <td className="num-cell">
                    {formatQty(a.system_quantity)} {a.material_unit}
                  </td>
                  <td className="num-cell font-semibold">
                    {formatQty(a.actual_quantity)} {a.material_unit}
                  </td>
                  <td
                    className={`num-cell font-bold ${
                      Number(a.difference_quantity) < 0 ? "text-[#B91C1C]" : "text-[#15803D]"
                    }`}
                  >
                    {Number(a.difference_quantity) > 0 ? "+" : ""}
                    {formatQty(a.difference_quantity)} {a.material_unit}
                  </td>
                  <td className="num-cell">{formatMoney(a.difference_value_uzs)}</td>
                  <td className="text-[11.5px] text-slate-600">{a.notes || "-"}</td>
                  {canWrite && (
                    <td>
                      {a.is_cancelled ? (
                        <span className="text-[11px] text-[#B91C1C]">Bekor</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCancelError("");
                            setCancelTarget({
                              endpoint: `/warehouse/audits/${a.id}/cancel/`,
                              title: `Inventarizatsiya #${a.id}`,
                            });
                          }}
                          className="text-[11px] text-[#B91C1C] hover:underline"
                        >
                          Bekor
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {auditsList.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-gray-500">
                    Inventarizatsiya yozuvlari topilmadi
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        <PaginationBar
          page={page}
          totalCount={
            tab === "incomes"
              ? incomesData?.count ?? 0
              : tab === "expenses"
              ? expensesData?.count ?? 0
              : tab === "transfers"
              ? transfersData?.count ?? 0
              : tab === "returns"
              ? returnsData?.count ?? 0
              : tab === "audits"
              ? auditsData?.count ?? 0
              : paymentsData?.count ?? 0
          }
          onPageChange={setPage}
        />
      </div>

      <FormaModal
        open={returnOpen}
        title="Yetkazib beruvchiga mahsulot qaytarish (Vozvrat)"
        onClose={() => setReturnOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createReturnMut.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ret-project" className="block text-[11.5px] font-semibold mb-1">Loyiha *</label>
              <select
                id="ret-project"
                name="ret_project"
                required
                value={retForm.project}
                onChange={(e) => setRetForm({ ...retForm, project: e.target.value })}
                className="excel-input w-full"
              >
                {projectList.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ret-date" className="block text-[11.5px] font-semibold mb-1">Sana *</label>
              <input
                id="ret-date"
                name="ret_date"
                type="date"
                required
                value={retForm.date}
                onChange={(e) => setRetForm({ ...retForm, date: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="ret-material" className="block text-[11.5px] font-semibold mb-1">Material *</label>
              <select
                id="ret-material"
                name="ret_material"
                required
                value={retForm.material}
                onChange={(e) => setRetForm({ ...retForm, material: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {categoryMaterials.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name} ({m.unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ret-supplier" className="block text-[11.5px] font-semibold mb-1">Yetkazib beruvchi *</label>
              <select
                id="ret-supplier"
                name="ret_supplier"
                required
                value={retForm.supplier}
                onChange={(e) => setRetForm({ ...retForm, supplier: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {(suppliersData?.results ?? []).map((s) => (
                  <option key={s.id} value={String(s.id)}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold mb-1">Qaytariladigan miqdor *</label>
              <NumericInput
                mode="quantity"
                required
                value={retForm.quantity}
                onValueChange={(v) => setRetForm({ ...retForm, quantity: v })}
                className="excel-input w-full text-right"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold mb-1">Narx (UZS, bo&apos;sh = o&apos;rtacha)</label>
              <NumericInput
                mode="currency"
                value={retForm.unit_price_uzs}
                onValueChange={(v) => setRetForm({ ...retForm, unit_price_uzs: v })}
                className="excel-input w-full text-right"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ret-refund-method" className="block text-[11.5px] font-semibold mb-1">Hisob-kitob usuli *</label>
              <select
                id="ret-refund-method"
                name="ret_refund_method"
                value={retForm.refund_method}
                onChange={(e) =>
                  setRetForm({
                    ...retForm,
                    refund_method: e.target.value as "DEBT_REDUCTION" | "CASH_REFUND" | "BANK_REFUND",
                  })
                }
                className="excel-input w-full"
              >
                <option value="DEBT_REDUCTION">Yetkazib beruvchi qarzidan ayirish</option>
                <option value="CASH_REFUND">Kassaga naqd pul qaytarildi</option>
                <option value="BANK_REFUND">Shotga pul qaytarildi</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ret-notes" className="block text-[11.5px] font-semibold mb-1">Izoh</label>
              <input
                id="ret-notes"
                name="ret_notes"
                type="text"
                value={retForm.notes}
                onChange={(e) => setRetForm({ ...retForm, notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
          {modalErr && <div className="text-[12px] text-[#B91C1C]">{modalErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReturnOpen(false)} className="excel-btn-secondary">
              Bekor
            </button>
            <button type="submit" disabled={createReturnMut.isPending} className="excel-btn-primary">
              {createReturnMut.isPending ? "Saqlanmoqda..." : "Saqlash (Vozvrat)"}
            </button>
          </div>
        </form>
      </FormaModal>

      <FormaModal
        open={auditOpen}
        title="Ombor inventarizatsiyasi (Sanoq farqini tuzatish)"
        onClose={() => setAuditOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createAuditMut.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="audit-project" className="block text-[11.5px] font-semibold mb-1">Loyiha *</label>
              <select
                id="audit-project"
                name="audit_project"
                required
                value={auditForm.project}
                onChange={(e) => setAuditForm({ ...auditForm, project: e.target.value })}
                className="excel-input w-full"
              >
                {projectList.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="audit-date" className="block text-[11.5px] font-semibold mb-1">Sana *</label>
              <input
                id="audit-date"
                name="audit_date"
                type="date"
                required
                value={auditForm.date}
                onChange={(e) => setAuditForm({ ...auditForm, date: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="audit-material" className="block text-[11.5px] font-semibold mb-1">Material *</label>
              <select
                id="audit-material"
                name="audit_material"
                required
                value={auditForm.material}
                onChange={(e) => setAuditForm({ ...auditForm, material: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {categoryMaterials.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name} ({m.unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11.5px] font-semibold mb-1">Haqiqiy sanoq qoldig&apos;i *</label>
              <NumericInput
                mode="quantity"
                required
                value={auditForm.actual_quantity}
                onValueChange={(v) => setAuditForm({ ...auditForm, actual_quantity: v })}
                className="excel-input w-full text-right"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="audit-notes" className="block text-[11.5px] font-semibold mb-1">Dalolatnoma izohi</label>
              <input
                id="audit-notes"
                name="audit_notes"
                type="text"
                value={auditForm.notes}
                onChange={(e) => setAuditForm({ ...auditForm, notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
          {modalErr && <div className="text-[12px] text-[#B91C1C]">{modalErr}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAuditOpen(false)} className="excel-btn-secondary">
              Bekor
            </button>
            <button type="submit" disabled={createAuditMut.isPending} className="excel-btn-primary">
              {createAuditMut.isPending ? "Saqlanmoqda..." : "Tasdiqlash"}
            </button>
          </div>
        </form>
      </FormaModal>

      <CancelModal
        open={Boolean(cancelTarget)}
        title={cancelTarget?.title ?? ""}
        loading={cancelMutation.isPending}
        error={cancelError}
        onClose={() => setCancelTarget(null)}
        onConfirm={(reason) => {
          if (cancelTarget) {
            cancelMutation.mutate({ endpoint: cancelTarget.endpoint, reason });
          }
        }}
      />

      <QuickCatalogModal
        open={createMatOpen}
        kind="material"
        defaultCategoryCode={code}
        onClose={() => setCreateMatOpen(false)}
        onCreated={() => {
          queryClient.invalidateQueries();
        }}
      />
    </div>
  );
}
