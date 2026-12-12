import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { List, Plus } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { NumericInput } from "../components/NumericInput";
import { SearchableSelect, type SelectOption } from "../components/SearchableSelect";
import { DeskDocumentView } from "../components/desk/DeskDocumentView";
import { DeskRecentSheet, type DeskTabKey } from "../components/desk/DeskRecentSheet";
import { calcUzs, ExcelSheetFrame, RowActionButtons } from "../components/desk/ExcelSheetFrame";
import { useUIStore } from "../store/useUIStore";
import { clearDraft, hasDraft, loadDraft, saveDraft } from "../utils/drafts";
import { formatMoney, formatQty, shiftDateISO, todayISO } from "../utils/format";
import { convertInputQtyToBase, getAvailableInputUnits } from "../utils/materialCalc";
import type {
  ConstructionProject,
  Currency,
  HousePurchase,
  Material,
  MaterialCategory,
  Paginated,
  PaymentMethod,
  ProjectStock,
  Supplier,
  SystemSettings,
} from "../types";

const TAB_LABELS: [DeskTabKey, string][] = [
  ["income", "Kirim"],
  ["expense", "Sarf"],
  ["transfer", "Ko'chirish"],
  ["payment", "To'lov"],
  ["payroll", "Ish haqi / Xarajat"],
  ["housing", "Uylar / Ijara"],
  ["revenue", "Pul yig'imi"],
];

const DEFAULT_RATE = "12850";

interface BaseDocHeader {
  project: string;
  date: string;
  notes: string;
}

interface CurrencyDocHeader extends BaseDocHeader {
  currency: Currency;
  exchange_rate: string;
  payment_method: PaymentMethod;
}

interface IncomeDocHeader extends CurrencyDocHeader {
  paid_amount_uzs: string;
}

interface TransferDocHeader {
  from_project: string;
  to_project: string;
  date: string;
  notes: string;
}

interface PayrollDocHeader extends BaseDocHeader {
  payment_method: PaymentMethod;
}

interface IncomeRow {
  material: string;
  supplier: string;
  input_unit: string;
  quantity: string;
  secondary_quantity: string;
  size_spec: string;
  unit_price: string;
  invoice_number: string;
}

interface ExpenseRow {
  material: string;
  input_unit: string;
  quantity: string;
  secondary_quantity: string;
  block_or_floor: string;
}

interface TransferRow {
  material: string;
  input_unit: string;
  quantity: string;
  secondary_quantity: string;
}

interface PaymentRow {
  supplier: string;
  category: string;
  amount: string;
}

interface PayrollRow {
  worker_or_brigade_name: string;
  work_description: string;
  accrued_amount_uzs: string;
  paid_amount_uzs: string;
}

interface ExtraExpenseRow {
  expense_category: string;
  title: string;
  amount: string;
}

interface HousePurchaseRow {
  project: string;
  owner_name: string;
  owner_phone: string;
  house_address: string;
  cadastral_number: string;
  agreed_price: string;
  currency: Currency;
  exchange_rate: string;
  paid_amount_uzs: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
}

interface HousePaymentRow {
  house_purchase: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
}

interface AllowanceRow {
  project: string;
  house_purchase: string;
  recipient_name: string;
  recipient_phone: string;
  period_month: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
}

interface RevenueRow {
  source_type: string;
  payer_name: string;
  apartment_info: string;
  amount: string;
}

function loadDocDraft<H extends object, R extends object>(
  key: string,
  makeHeader: () => H,
  makeRow: () => R
): { header: H; rows: R[]; restored: boolean } {
  const { value, restored } = loadDraft<{ header?: Partial<H>; rows?: Partial<R>[] }>(key, {});
  const header = { ...makeHeader(), ...(value.header ?? {}) };
  const rows =
    Array.isArray(value.rows) && value.rows.length > 0
      ? value.rows.map((r) => ({ ...makeRow(), ...r }))
      : [makeRow()];
  return { header, rows, restored };
}

function loadRowsDraft<T>(key: string, makeDefault: () => T): { rows: T[]; restored: boolean } {
  const { value, restored } = loadDraft<{ rows?: T[] }>(key, {});
  if (Array.isArray(value.rows) && value.rows.length > 0) {
    return { rows: value.rows.map((r) => ({ ...makeDefault(), ...r })), restored };
  }
  return { rows: [makeDefault()], restored: false };
}

function OneCHeaderStrip({
  idPrefix,
  projectOptions,
  project,
  onProject,
  date,
  onDate,
  notes,
  onNotes,
  currency,
  exchangeRate,
  onCurrency,
  onExchangeRate,
  paymentMethod,
  onPaymentMethod,
  cashFirst = false,
  extraControls,
}: {
  idPrefix: string;
  projectOptions: SelectOption[];
  project: string;
  onProject: (v: string) => void;
  date: string;
  onDate: (v: string) => void;
  notes: string;
  onNotes: (v: string) => void;
  currency?: Currency;
  exchangeRate?: string;
  onCurrency?: (v: Currency) => void;
  onExchangeRate?: (v: string) => void;
  paymentMethod?: PaymentMethod;
  onPaymentMethod?: (v: PaymentMethod) => void;
  cashFirst?: boolean;
  extraControls?: React.ReactNode;
}) {
  const hasCur = Boolean(currency && onCurrency && onExchangeRate);
  const hasPay = Boolean(paymentMethod && onPaymentMethod);
  const cols =
    extraControls && hasCur && hasPay
      ? "lg:grid-cols-6"
      : hasCur && hasPay
      ? "lg:grid-cols-5"
      : hasPay
      ? "lg:grid-cols-4"
      : "lg:grid-cols-3";

  return (
    <div className={`px-3.5 py-2.5 bg-[#F1F5F9] border-b border-[#CBD5E1] grid grid-cols-1 sm:grid-cols-2 ${cols} gap-2.5 items-end`}>
      <div>
        <label htmlFor={`${idPrefix}-project`} className="block text-[11px] font-semibold text-slate-700 mb-1">
          Loyiha *
        </label>
        <SearchableSelect
          id={`${idPrefix}-project`}
          ariaLabel="Hujjat loyihasi"
          variant="form"
          value={project}
          onChange={onProject}
          options={projectOptions}
          searchPlaceholder="Loyihani izlash..."
        />
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label htmlFor={`${idPrefix}-date`} className="text-[11px] font-semibold text-slate-700">
            Sana *
          </label>
          <span className="inline-flex items-center gap-1 text-[10.5px]">
            <button
              type="button"
              onClick={() => onDate(todayISO())}
              className="min-h-[24px] px-2 py-0.5 rounded bg-white border border-[#CBD5E1] text-[#107C41] hover:bg-emerald-50 font-medium"
            >
              Bugun
            </button>
            <button
              type="button"
              onClick={() => onDate(shiftDateISO(todayISO(), -1))}
              className="min-h-[24px] px-2 py-0.5 rounded bg-white border border-[#CBD5E1] text-slate-600 hover:bg-slate-100"
            >
              Kecha
            </button>
          </span>
        </div>
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={date}
          onChange={(e) => onDate(e.target.value)}
          className="excel-input py-1.5 text-[12.5px] bg-white w-full"
        />
      </div>

      {hasCur && currency && onCurrency && onExchangeRate && (
        <div>
          <label htmlFor={`${idPrefix}-currency`} className="block text-[11px] font-semibold text-slate-700 mb-1">
            Valyuta / Kurs
          </label>
          <div className="flex items-center gap-1">
            <select
              id={`${idPrefix}-currency`}
              aria-label="Hujjat valyutasi"
              value={currency}
              onChange={(e) => onCurrency(e.target.value as Currency)}
              className="excel-input py-1.5 text-[12.5px] bg-white w-[74px] shrink-0"
            >
              <option value="UZS">UZS</option>
              <option value="USD">USD</option>
            </select>
            {currency === "USD" ? (
              <NumericInput
                aria-label="Hujjat USD kursi"
                mode="rate"
                min={1}
                value={exchangeRate ?? DEFAULT_RATE}
                onValueChange={onExchangeRate}
                className="excel-input py-1.5 text-[12.5px] text-right bg-white min-w-0 flex-1 w-auto"
              />
            ) : (
              <span className="excel-input py-1.5 text-[12px] text-slate-500 bg-slate-50 text-center min-w-0 flex-1 w-auto">
                1 : 1
              </span>
            )}
          </div>
        </div>
      )}

      {hasPay && paymentMethod && onPaymentMethod && (
        <div>
          <label htmlFor={`${idPrefix}-method`} className="block text-[11px] font-semibold text-slate-700 mb-1">
            Usul
          </label>
          <select
            id={`${idPrefix}-method`}
            value={paymentMethod}
            onChange={(e) => onPaymentMethod(e.target.value as PaymentMethod)}
            className="excel-input py-1.5 text-[12.5px] bg-white w-full"
          >
            {cashFirst ? (
              <>
                <option value="CASH">Naqd</option>
                <option value="BANK_TRANSFER">Shotdan</option>
              </>
            ) : (
              <>
                <option value="BANK_TRANSFER">Shotdan</option>
                <option value="CASH">Naqd</option>
              </>
            )}
          </select>
        </div>
      )}

      {extraControls}

      <div>
        <label htmlFor={`${idPrefix}-notes`} className="block text-[11px] font-semibold text-slate-700 mb-1">
          Izoh
        </label>
        <input
          id={`${idPrefix}-notes`}
          type="text"
          placeholder="Hujjat izohi..."
          value={notes}
          onChange={(e) => onNotes(e.target.value)}
          className="excel-input py-1.5 text-[12.5px] bg-white w-full"
        />
      </div>
    </div>
  );
}

export function OperatorDeskPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);

  const rawTab = searchParams.get("tab") as DeskTabKey | null;
  const tab: DeskTabKey = rawTab && TAB_LABELS.some(([k]) => k === rawTab) ? rawTab : "income";
  const categoryFilter = (searchParams.get("category") || "").trim().toUpperCase();
  const [payrollMode, setPayrollMode] = useState<"payroll" | "extra">("payroll");
  const [housingSub, setHousingSub] = useState<"house_purchase" | "house_payment" | "allowance">(
    "house_purchase"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [restoredNotice, setRestoredNotice] = useState(false);

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
  });
  const { data: categories } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
  });
  const { data: materials } = useQuery<Material[]>({
    queryKey: ["materials"],
    queryFn: async () => (await apiClient.get("/warehouse/materials/")).data,
  });
  const { data: suppliersData } = useQuery<Paginated<Supplier>>({
    queryKey: ["suppliers"],
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/", { params: { page_size: 500 } })).data,
  });
  const { data: stocks } = useQuery<ProjectStock[]>({
    queryKey: ["project-stocks"],
    queryFn: async () => (await apiClient.get("/warehouse/stocks/")).data,
  });
  const { data: housesData } = useQuery<Paginated<HousePurchase>>({
    queryKey: ["house-purchases", "active-for-desk"],
    queryFn: async () =>
      (
        await apiClient.get("/finance/house-purchases/", {
          params: { is_cancelled: false, page_size: 500 },
        })
      ).data,
  });
  const { data: sysSettings } = useQuery<SystemSettings>({
    queryKey: ["system-settings"],
    queryFn: async () => (await apiClient.get("/auth/settings/")).data,
    staleTime: 60_000,
  });

  const projects = projectsData?.results ?? [];
  const suppliers = suppliersData?.results ?? [];
  const matList = materials ?? [];
  const catList = categories ?? [];
  const houseList = housesData?.results ?? [];

  const calcSecondary = (qty: string, mat?: Material): string => {
    const q = Number(qty || 0);
    const factor = Number(mat?.secondary_per_unit || 0);
    if (!mat?.secondary_unit || !(factor > 0) || !(q > 0)) return "";
    return String(Math.round(q * factor * 100) / 100);
  };

  const calcPrimary = (secQty: string, mat?: Material): string => {
    const s = Number(secQty || 0);
    const factor = Number(mat?.secondary_per_unit || 0);
    if (!mat?.secondary_unit || !(factor > 0) || !(s > 0)) return "";
    return String(Math.round((s / factor) * 100) / 100);
  };

  const renderQtyUnitCell = ({
    mat,
    value,
    inputUnit,
    ariaLabel,
    unitAriaLabel,
    onQtyChange,
    onUnitChange,
  }: {
    mat?: Material;
    value: string;
    inputUnit: string;
    ariaLabel: string;
    unitAriaLabel: string;
    onQtyChange: (v: string) => void;
    onUnitChange: (nextUnit: string) => void;
  }) => {
    const opts = getAvailableInputUnits(mat);
    const activeUnit = inputUnit && opts.some((o) => o.unit === inputUnit) ? inputUnit : mat?.unit ?? "";
    return (
      <div className="flex items-center">
        <NumericInput
          aria-label={ariaLabel}
          mode="quantity"
          min={0.01}
          placeholder={activeUnit || "0"}
          value={value}
          onValueChange={onQtyChange}
          className="excel-cell-input text-right min-w-[70px]"
        />
        {opts.length > 1 ? (
          <select
            aria-label={unitAriaLabel}
            value={activeUnit}
            onChange={(e) => onUnitChange(e.target.value)}
            className="ml-1 min-h-[26px] rounded border border-[#CBD5E1] bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#107C41] focus:outline-none focus-visible:border-[#107C41] focus-visible:ring-2 focus-visible:ring-[#107C41]/30"
          >
            {opts.map((o) => (
              <option key={o.unit} value={o.unit}>
                {o.label}
              </option>
            ))}
          </select>
        ) : activeUnit ? (
          <span className="px-1.5 text-[11px] font-medium text-slate-500 shrink-0">{activeUnit}</span>
        ) : null}
      </div>
    );
  };

  const renderSecondaryOrPreviewCell = ({
    mat,
    quantity,
    secondaryQuantity,
    inputUnit,
    sizeSpec,
    idx,
    onSecondaryChange,
    onSizeSpecChange,
  }: {
    mat?: Material;
    quantity: string;
    secondaryQuantity: string;
    inputUnit: string;
    sizeSpec?: string;
    idx: number;
    onSecondaryChange: (v: string) => void;
    onSizeSpecChange?: (v: string) => void;
  }) => {
    if (onSizeSpecChange && mat?.category_code === "PLITA") {
      return (
        <input
          aria-label={`Plita razmeri (${idx + 1}-qator)`}
          type="text"
          placeholder="600x120"
          value={sizeSpec ?? ""}
          onChange={(e) => onSizeSpecChange(e.target.value)}
          className="excel-cell-input"
        />
      );
    }
    const opts = getAvailableInputUnits(mat);
    const activeUnit = inputUnit && opts.some((o) => o.unit === inputUnit) ? inputUnit : mat?.unit ?? "";
    if (mat && activeUnit && activeUnit !== mat.unit) {
      const conv = convertInputQtyToBase(mat, activeUnit, Number(quantity || 0));
      return (
        <div className="px-2 py-1 text-right text-[11.5px] font-semibold text-[#107C41] tabular-nums whitespace-nowrap bg-emerald-50/40 rounded">
          {conv.baseQty > 0 ? (
            <>
              <span>
                = {formatQty(conv.baseQty)} {mat.unit}
              </span>
              {conv.secondaryQty && mat.secondary_unit && mat.secondary_unit !== activeUnit ? (
                <span className="text-slate-600 font-normal">
                  {" "}
                  ({formatQty(conv.secondaryQty)} {mat.secondary_unit})
                </span>
              ) : null}
            </>
          ) : (
            <span className="text-slate-400 font-normal">→ {mat.unit}</span>
          )}
        </div>
      );
    }
    if (mat?.secondary_unit) {
      return (
        <div className="flex items-center">
          <NumericInput
            aria-label={`Qo'shimcha miqdor (${idx + 1}-qator)`}
            mode="quantity"
            min={0}
            placeholder={mat.secondary_unit}
            value={secondaryQuantity}
            onValueChange={onSecondaryChange}
            className="excel-cell-input text-right"
          />
          <span className="px-1.5 text-[11px] font-semibold text-[#107C41] shrink-0">
            {mat.secondary_unit}
          </span>
        </div>
      );
    }
    return <span className="block px-2 text-center text-slate-400 text-[12px]">—</span>;
  };

  const projectOptions = useMemo<SelectOption[]>(
    () => projects.map((p) => ({ value: String(p.id), label: p.name, keywords: `${p.code} ${p.address}` })),
    [projects]
  );
  const materialOptions = useMemo<SelectOption[]>(() => {
    const scoped = categoryFilter
      ? matList.filter((m) => m.category_code.toUpperCase() === categoryFilter)
      : matList;
    const source = scoped.length > 0 ? scoped : matList;
    return source.map((m) => ({
      value: String(m.id),
      label: `[${m.category_name}] ${m.name} (${m.unit}${m.secondary_unit && Number(m.secondary_per_unit) > 0 ? ` · 1=${Number(m.secondary_per_unit)} ${m.secondary_unit}` : ""})`,
      keywords: `${m.category_code} ${m.unit} ${m.secondary_unit} ${m.specs}`,
    }));
  }, [matList, categoryFilter]);
  const supplierOptions = useMemo<SelectOption[]>(
    () =>
      suppliers.map((s) => ({
        value: String(s.id),
        label: s.name,
        keywords: `${s.phone} ${s.inn} ${s.contact_person}`,
      })),
    [suppliers]
  );
  const categoryOptions = useMemo<SelectOption[]>(
    () => catList.map((c) => ({ value: String(c.id), label: c.name, keywords: c.code })),
    [catList]
  );
  const houseOptions = useMemo<SelectOption[]>(
    () =>
      houseList.map((h) => ({
        value: String(h.id),
        label: `[${h.project_name}] ${h.owner_name} — ${h.house_address}`,
        keywords: `${h.owner_phone} ${h.cadastral_number}`,
      })),
    [houseList]
  );

  const effectiveRate = sysSettings?.default_usd_rate
    ? String(Number(sysSettings.default_usd_rate))
    : DEFAULT_RATE;
  const effectiveCurrency: Currency = sysSettings?.default_currency ?? "UZS";
  const preferredProjectId = selectedProjectId
    ? String(selectedProjectId)
    : projects.length === 1
    ? String(projects[0].id)
    : "";

  // 1C Doc Header + Row factories
  const makeIncomeDoc = (): IncomeDocHeader => ({
    project: preferredProjectId,
    date: todayISO(),
    currency: effectiveCurrency,
    exchange_rate: effectiveRate,
    paid_amount_uzs: "0",
    payment_method: "BANK_TRANSFER",
    notes: "",
  });
  const makeIncomeRow = (): IncomeRow => ({
    material: "",
    supplier: "",
    input_unit: "",
    quantity: "",
    secondary_quantity: "",
    size_spec: "",
    unit_price: "",
    invoice_number: "",
  });

  const makeExpenseDoc = (): BaseDocHeader => ({
    project: preferredProjectId,
    date: todayISO(),
    notes: "",
  });
  const makeExpenseRow = (): ExpenseRow => ({
    material: "",
    input_unit: "",
    quantity: "",
    secondary_quantity: "",
    block_or_floor: "",
  });

  const makeTransferDoc = (): TransferDocHeader => ({
    from_project: preferredProjectId,
    to_project: "",
    date: todayISO(),
    notes: "",
  });
  const makeTransferRow = (): TransferRow => ({
    material: "",
    input_unit: "",
    quantity: "",
    secondary_quantity: "",
  });

  const makeCurrencyDoc = (method: PaymentMethod): CurrencyDocHeader => ({
    project: preferredProjectId,
    date: todayISO(),
    currency: effectiveCurrency,
    exchange_rate: effectiveRate,
    payment_method: method,
    notes: "",
  });
  const makePaymentRow = (): PaymentRow => ({ supplier: "", category: "", amount: "" });
  const makePayrollDoc = (): PayrollDocHeader => ({
    project: preferredProjectId,
    date: todayISO(),
    payment_method: "CASH",
    notes: "",
  });
  const makePayrollRow = (): PayrollRow => ({
    worker_or_brigade_name: "",
    work_description: "",
    accrued_amount_uzs: "",
    paid_amount_uzs: "",
  });
  const makeExtraRow = (): ExtraExpenseRow => ({
    expense_category: "EXTRA",
    title: "",
    amount: "",
  });
  const makeRevenueRow = (): RevenueRow => ({
    source_type: "APARTMENT_SALE",
    payer_name: "",
    apartment_info: "",
    amount: "",
  });

  const makeHouseRow = (): HousePurchaseRow => ({
    project: preferredProjectId,
    owner_name: "",
    owner_phone: "",
    house_address: "",
    cadastral_number: "",
    agreed_price: "",
    currency: effectiveCurrency,
    exchange_rate: effectiveRate,
    paid_amount_uzs: "0",
    payment_method: "CASH",
    date: todayISO(),
    notes: "",
  });
  const makeHousePayRow = (): HousePaymentRow => ({
    house_purchase: "",
    amount: "",
    currency: effectiveCurrency,
    exchange_rate: effectiveRate,
    payment_method: "CASH",
    date: todayISO(),
    notes: "",
  });
  const makeAllowanceRow = (): AllowanceRow => ({
    project: preferredProjectId,
    house_purchase: "",
    recipient_name: "",
    recipient_phone: "",
    period_month: todayISO().slice(0, 7),
    amount: "",
    currency: effectiveCurrency,
    exchange_rate: effectiveRate,
    payment_method: "CASH",
    date: todayISO(),
    notes: "",
  });

  // States
  const [incomeDoc, setIncomeDoc] = useState<IncomeDocHeader>(() => loadDocDraft("sheet_income", makeIncomeDoc, makeIncomeRow).header);
  const [incomeRows, setIncomeRows] = useState<IncomeRow[]>(() => loadDocDraft("sheet_income", makeIncomeDoc, makeIncomeRow).rows);

  const [expenseDoc, setExpenseDoc] = useState<BaseDocHeader>(() => loadDocDraft("sheet_expense", makeExpenseDoc, makeExpenseRow).header);
  const [expenseRows, setExpenseRows] = useState<ExpenseRow[]>(() => loadDocDraft("sheet_expense", makeExpenseDoc, makeExpenseRow).rows);

  const [transferDoc, setTransferDoc] = useState<TransferDocHeader>(() => loadDocDraft("sheet_transfer", makeTransferDoc, makeTransferRow).header);
  const [transferRows, setTransferRows] = useState<TransferRow[]>(() => loadDocDraft("sheet_transfer", makeTransferDoc, makeTransferRow).rows);

  const [paymentDoc, setPaymentDoc] = useState<CurrencyDocHeader>(() => loadDocDraft("sheet_payment", () => makeCurrencyDoc("BANK_TRANSFER"), makePaymentRow).header);
  const [paymentRows, setPaymentRows] = useState<PaymentRow[]>(() => loadDocDraft("sheet_payment", () => makeCurrencyDoc("BANK_TRANSFER"), makePaymentRow).rows);

  const [payrollDoc, setPayrollDoc] = useState<PayrollDocHeader>(() => loadDocDraft("sheet_payroll", makePayrollDoc, makePayrollRow).header);
  const [payrollRows, setPayrollRows] = useState<PayrollRow[]>(() => loadDocDraft("sheet_payroll", makePayrollDoc, makePayrollRow).rows);

  const [extraDoc, setExtraDoc] = useState<CurrencyDocHeader>(() => loadDocDraft("sheet_extra", () => makeCurrencyDoc("CASH"), makeExtraRow).header);
  const [extraRows, setExtraRows] = useState<ExtraExpenseRow[]>(() => loadDocDraft("sheet_extra", () => makeCurrencyDoc("CASH"), makeExtraRow).rows);

  const [revenueDoc, setRevenueDoc] = useState<CurrencyDocHeader>(() => loadDocDraft("sheet_revenue", () => makeCurrencyDoc("CASH"), makeRevenueRow).header);
  const [revenueRows, setRevenueRows] = useState<RevenueRow[]>(() => loadDocDraft("sheet_revenue", () => makeCurrencyDoc("CASH"), makeRevenueRow).rows);

  const [houseRows, setHouseRows] = useState<HousePurchaseRow[]>(() => loadRowsDraft("sheet_house", makeHouseRow).rows);
  const [housePayRows, setHousePayRows] = useState<HousePaymentRow[]>(() => loadRowsDraft("sheet_house_pay", makeHousePayRow).rows);
  const [allowanceRows, setAllowanceRows] = useState<AllowanceRow[]>(() => loadRowsDraft("sheet_allowance", makeAllowanceRow).rows);

  const qDoc = searchParams.get("doc");
  const openedDocId = qDoc && /^\d+$/.test(qDoc) ? Number(qDoc) : null;
  const viewMode: "list" | "form" =
    openedDocId !== null ||
    searchParams.get("mode") === "form" ||
    Boolean(searchParams.get("category")) ||
    Boolean(searchParams.get("house"))
      ? "form"
      : "list";

  const activeViewKey =
    tab === "payroll"
      ? `payroll:${payrollMode}`
      : tab === "housing"
      ? `housing:${housingSub}`
      : tab;

  const goToList = (nextTab: DeskTabKey = tab) => {
    const p: Record<string, string> = { tab: nextTab };
    if (nextTab === "housing") p.sub = housingSub;
    if (nextTab === "payroll") p.payroll_mode = payrollMode;
    setSearchParams(p);
  };

  const goToNewForm = (nextTab: DeskTabKey = tab) => {
    const p: Record<string, string> = { tab: nextTab, mode: "form" };
    if (nextTab === "housing") p.sub = housingSub;
    if (nextTab === "payroll") p.payroll_mode = payrollMode;
    setSearchParams(p);
  };

  const goToDoc = (id: number) => {
    const p: Record<string, string> = { tab, doc: String(id) };
    if (tab === "housing") p.sub = housingSub;
    if (tab === "payroll") p.payroll_mode = payrollMode;
    setSearchParams(p);
  };

  const activeDraftKey =
    tab === "payroll"
      ? payrollMode === "payroll"
        ? "sheet_payroll"
        : "sheet_extra"
      : tab === "housing"
      ? housingSub === "house_purchase"
        ? "sheet_house"
        : housingSub === "house_payment"
        ? "sheet_house_pay"
        : "sheet_allowance"
      : `sheet_${tab}`;

  useEffect(() => {
    const qTab = searchParams.get("tab") as DeskTabKey | null;
    const qPayroll = searchParams.get("payroll_mode");
    if (qTab === "payroll" && (qPayroll === "payroll" || qPayroll === "extra")) {
      setPayrollMode(qPayroll);
    }
    const qSub = searchParams.get("sub");
    const qHouse = searchParams.get("house");
    if (qTab === "housing" && (qSub === "house_purchase" || qSub === "house_payment" || qSub === "allowance")) {
      setHousingSub(qSub);
      if (qSub === "house_payment" && qHouse) {
        setHousePayRows((prev) => prev.map((r, i) => (i === 0 ? { ...r, house_purchase: qHouse } : r)));
      }
    }
  }, [searchParams]);

  useEffect(() => {
    if (!categoryFilter || matList.length === 0) return;
    const isMatch = (matId: string) => {
      if (!matId) return true;
      const m = matList.find((x) => String(x.id) === matId);
      return Boolean(m && m.category_code.toUpperCase() === categoryFilter);
    };
    if (tab === "expense") {
      setExpenseRows((prev) =>
        prev.some((r) => !isMatch(r.material))
          ? prev.map((r) => (isMatch(r.material) ? r : makeExpenseRow()))
          : prev
      );
    } else if (tab === "income") {
      setIncomeRows((prev) =>
        prev.some((r) => !isMatch(r.material))
          ? prev.map((r) => (isMatch(r.material) ? r : makeIncomeRow()))
          : prev
      );
    }
  }, [categoryFilter, tab, matList]);

  useEffect(() => {
    setRestoredNotice(hasDraft(activeDraftKey));
    setError("");
  }, [activeDraftKey]);

  useEffect(() => {
    if (!sysSettings) return;
    if (!hasDraft("sheet_income")) setIncomeDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_payment")) setPaymentDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_extra")) setExtraDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_revenue")) setRevenueDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_house")) setHouseRows((rows) => rows.map((r) => ({ ...r, currency: effectiveCurrency, exchange_rate: effectiveRate })));
    if (!hasDraft("sheet_house_pay")) setHousePayRows((rows) => rows.map((r) => ({ ...r, currency: effectiveCurrency, exchange_rate: effectiveRate })));
    if (!hasDraft("sheet_allowance")) setAllowanceRows((rows) => rows.map((r) => ({ ...r, currency: effectiveCurrency, exchange_rate: effectiveRate })));
  }, [sysSettings, effectiveCurrency, effectiveRate]);

  useEffect(() => {
    if (!preferredProjectId) return;
    const fillHeader = <H extends { project: string }>(key: string, setter: React.Dispatch<React.SetStateAction<H>>) => {
      if (!hasDraft(key)) setter((d) => (d.project ? d : { ...d, project: preferredProjectId }));
    };
    fillHeader("sheet_income", setIncomeDoc);
    fillHeader("sheet_expense", setExpenseDoc);
    fillHeader("sheet_payment", setPaymentDoc);
    fillHeader("sheet_payroll", setPayrollDoc);
    fillHeader("sheet_extra", setExtraDoc);
    fillHeader("sheet_revenue", setRevenueDoc);
    if (!hasDraft("sheet_transfer")) setTransferDoc((d) => (d.from_project ? d : { ...d, from_project: preferredProjectId }));
    if (!hasDraft("sheet_house")) setHouseRows((rows) => rows.map((r) => (r.project ? r : { ...r, project: preferredProjectId })));
    if (!hasDraft("sheet_allowance")) setAllowanceRows((rows) => rows.map((r) => (r.project ? r : { ...r, project: preferredProjectId })));
  }, [preferredProjectId]);

  const makeDocOps = <H extends object, R extends object>(
    draftKey: string,
    header: H,
    rows: R[],
    setHeader: React.Dispatch<React.SetStateAction<H>>,
    setRows: React.Dispatch<React.SetStateAction<R[]>>,
    makeBlankHeader: () => H,
    makeBlankRow: () => R
  ) => ({
    updateHeader: (patch: Partial<H>) =>
      setHeader((prev) => {
        const nextHeader = { ...prev, ...patch };
        saveDraft(draftKey, { header: nextHeader, rows });
        return nextHeader;
      }),
    updateRow: (idx: number, patch: Partial<R>) =>
      setRows((prev) => {
        const nextRows = prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
        saveDraft(draftKey, { header, rows: nextRows });
        return nextRows;
      }),
    addRows: (count = 1) =>
      setRows((prev) => {
        const nextRows = [...prev, ...Array.from({ length: count }, () => makeBlankRow())];
        saveDraft(draftKey, { header, rows: nextRows });
        return nextRows;
      }),
    duplicateRow: (idx: number) =>
      setRows((prev) => {
        const nextRows = [...prev.slice(0, idx + 1), { ...prev[idx] }, ...prev.slice(idx + 1)];
        saveDraft(draftKey, { header, rows: nextRows });
        return nextRows;
      }),
    removeRow: (idx: number) =>
      setRows((prev) => {
        if (prev.length <= 1) return prev;
        const nextRows = prev.filter((_, i) => i !== idx);
        saveDraft(draftKey, { header, rows: nextRows });
        return nextRows;
      }),
    clear: () => {
      clearDraft(draftKey);
      setRestoredNotice(false);
      setHeader(makeBlankHeader());
      setRows([makeBlankRow()]);
    },
  });

  const makeSheetOps = <T extends object>(
    draftKey: string,
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    makeBlank: () => T
  ) => ({
    updateRow: (idx: number, patch: Partial<T>) =>
      setter((prev) => {
        const next = prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
        saveDraft(draftKey, { rows: next });
        return next;
      }),
    addRows: (count = 1) =>
      setter((prev) => {
        const last = (prev[prev.length - 1] ?? makeBlank()) as Record<string, unknown>;
        const extra: T[] = Array.from({ length: count }, () => {
          const base = makeBlank() as Record<string, unknown>;
          for (const key of ["project", "date", "currency", "exchange_rate", "payment_method"]) {
            if (key in last && key in base) base[key] = last[key];
          }
          return base as T;
        });
        const next = [...prev, ...extra];
        saveDraft(draftKey, { rows: next });
        return next;
      }),
    duplicateRow: (idx: number) =>
      setter((prev) => {
        const next = [...prev.slice(0, idx + 1), { ...prev[idx] }, ...prev.slice(idx + 1)];
        saveDraft(draftKey, { rows: next });
        return next;
      }),
    removeRow: (idx: number) =>
      setter((prev) => {
        if (prev.length <= 1) return prev;
        const next = prev.filter((_, i) => i !== idx);
        saveDraft(draftKey, { rows: next });
        return next;
      }),
    clear: () => {
      clearDraft(draftKey);
      setRestoredNotice(false);
      setter([makeBlank()]);
    },
  });

  const incOps = makeDocOps("sheet_income", incomeDoc, incomeRows, setIncomeDoc, setIncomeRows, makeIncomeDoc, makeIncomeRow);
  const expOps = makeDocOps("sheet_expense", expenseDoc, expenseRows, setExpenseDoc, setExpenseRows, makeExpenseDoc, makeExpenseRow);
  const trOps = makeDocOps("sheet_transfer", transferDoc, transferRows, setTransferDoc, setTransferRows, makeTransferDoc, makeTransferRow);
  const payOps = makeDocOps("sheet_payment", paymentDoc, paymentRows, setPaymentDoc, setPaymentRows, () => makeCurrencyDoc("BANK_TRANSFER"), makePaymentRow);
  const prOps = makeDocOps("sheet_payroll", payrollDoc, payrollRows, setPayrollDoc, setPayrollRows, makePayrollDoc, makePayrollRow);
  const extOps = makeDocOps("sheet_extra", extraDoc, extraRows, setExtraDoc, setExtraRows, () => makeCurrencyDoc("CASH"), makeExtraRow);
  const revOps = makeDocOps("sheet_revenue", revenueDoc, revenueRows, setRevenueDoc, setRevenueRows, () => makeCurrencyDoc("CASH"), makeRevenueRow);

  const hpOps = makeSheetOps("sheet_house", setHouseRows, makeHouseRow);
  const hppOps = makeSheetOps("sheet_house_pay", setHousePayRows, makeHousePayRow);
  const aaOps = makeSheetOps("sheet_allowance", setAllowanceRows, makeAllowanceRow);

  const currentStockLookup = (projectIdStr: string, materialIdStr: string): ProjectStock | undefined => {
    if (!projectIdStr || !materialIdStr || !stocks) return undefined;
    return stocks.find((s) => s.project === Number(projectIdStr) && s.material === Number(materialIdStr));
  };

  async function submitAtomicDoc<H extends object, R extends object>({
    endpoint,
    rows,
    isTouched,
    validate,
    buildPayload,
    clearFn,
    successNoun,
  }: {
    endpoint: string;
    rows: R[];
    isTouched: (r: R) => boolean;
    validate: (activeRows: R[]) => string | null;
    buildPayload: (activeRows: R[]) => Record<string, unknown>;
    clearFn: () => void;
    successNoun: string;
    _headerType?: H;
  }) {
    setError("");
    const active = rows.filter(isTouched);
    const toProcess = active.length > 0 ? active : [rows[0]];
    const msg = validate(toProcess);
    if (msg) {
      setError(msg);
      return;
    }

    setSaving(true);
    try {
      const res = await apiClient.post<{ count: number }>(endpoint, buildPayload(toProcess));
      clearFn();
      addToast("success", `${res.data.count} ta ${successNoun} (1C hujjat) saqlandi!`);
      queryClient.invalidateQueries();
      goToList();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function submitBatch<T>(
    rows: T[],
    isTouched: (r: T) => boolean,
    validateRow: (r: T, rowNum: number) => string | null,
    postRow: (r: T) => Promise<void>,
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    draftKey: string,
    makeBlank: () => T,
    successNoun: string
  ) {
    setError("");
    const activeEntries = rows.map((row, idx) => ({ row, idx })).filter(({ row }) => isTouched(row));
    const toProcess = activeEntries.length > 0 ? activeEntries : [{ row: rows[0], idx: 0 }];
    for (const { row, idx } of toProcess) {
      const msg = validateRow(row, idx + 1);
      if (msg) {
        setError(msg);
        return;
      }
    }
    setSaving(true);
    const savedIndices = new Set<number>();
    try {
      for (const { row, idx } of toProcess) {
        try {
          await postRow(row);
          savedIndices.add(idx);
        } catch (err) {
          setError(`${idx + 1}-qator xatosi: ${extractErrorMessage(err)}`);
          break;
        }
      }
      if (savedIndices.size > 0) {
        const remaining = rows.filter((_, i) => !savedIndices.has(i));
        if (remaining.length === 0 || remaining.every((r) => !isTouched(r))) {
          clearDraft(draftKey);
          setRestoredNotice(false);
          setter([makeBlank()]);
        } else {
          saveDraft(draftKey, { rows: remaining });
          setter(remaining);
        }
        addToast("success", `${savedIndices.size} ta ${successNoun} muvaffaqiyatli saqlandi!`);
        queryClient.invalidateQueries();
        if (savedIndices.size === toProcess.length) goToList();
      }
    } finally {
      setSaving(false);
    }
  }

  const handleCopyAsNew = (doc: Record<string, unknown>) => {
    const today = todayISO();
    const s = (k: string) => (doc[k] == null ? "" : String(doc[k]));
    if (activeViewKey === "income") {
      setIncomeDoc({
        project: s("project"),
        date: today,
        currency: (doc.currency as Currency) || effectiveCurrency,
        exchange_rate: s("exchange_rate") || effectiveRate,
        paid_amount_uzs: "0",
        payment_method: (doc.payment_method as PaymentMethod) || "BANK_TRANSFER",
        notes: s("notes"),
      });
      setIncomeRows([{
        material: s("material"),
        supplier: s("supplier"),
        input_unit: s("input_unit"),
        quantity: s("input_quantity") || s("quantity"),
        secondary_quantity: s("secondary_quantity"),
        size_spec: s("size_spec"),
        unit_price: s("input_unit_price") || s("unit_price"),
        invoice_number: "",
      }]);
    } else if (activeViewKey === "expense") {
      setExpenseDoc({ project: s("project"), date: today, notes: s("notes") });
      setExpenseRows([{ material: s("material"), input_unit: s("input_unit"), quantity: s("input_quantity") || s("quantity"), secondary_quantity: s("secondary_quantity"), block_or_floor: s("block_or_floor") }]);
    } else if (activeViewKey === "transfer") {
      setTransferDoc({ from_project: s("from_project"), to_project: s("to_project"), date: today, notes: s("notes") });
      setTransferRows([{ material: s("material"), input_unit: s("input_unit"), quantity: s("input_quantity") || s("quantity"), secondary_quantity: s("secondary_quantity") }]);
    } else if (activeViewKey === "payment") {
      setPaymentDoc({ project: s("project"), date: today, currency: (doc.currency as Currency) || effectiveCurrency, exchange_rate: s("exchange_rate") || effectiveRate, payment_method: (doc.payment_method as PaymentMethod) || "BANK_TRANSFER", notes: s("notes") });
      setPaymentRows([{ supplier: s("supplier"), category: s("category"), amount: s("amount") }]);
    } else if (activeViewKey === "payroll:payroll") {
      setPayrollDoc({ project: s("project"), date: today, payment_method: (doc.payment_method as PaymentMethod) || "CASH", notes: s("notes") });
      setPayrollRows([{ worker_or_brigade_name: s("worker_or_brigade_name"), work_description: s("work_description"), accrued_amount_uzs: s("accrued_amount_uzs"), paid_amount_uzs: s("paid_amount_uzs") }]);
    } else if (activeViewKey === "payroll:extra") {
      setExtraDoc({ project: s("project"), date: today, currency: (doc.currency as Currency) || effectiveCurrency, exchange_rate: s("exchange_rate") || effectiveRate, payment_method: (doc.payment_method as PaymentMethod) || "CASH", notes: s("notes") });
      setExtraRows([{ expense_category: s("category") || "EXTRA", title: s("title"), amount: s("amount") }]);
    } else if (activeViewKey === "housing:house_purchase") {
      setHouseRows([{ project: s("project"), owner_name: s("owner_name"), owner_phone: s("owner_phone"), house_address: s("house_address"), cadastral_number: s("cadastral_number"), agreed_price: s("agreed_price"), currency: (doc.currency as Currency) || effectiveCurrency, exchange_rate: s("exchange_rate") || effectiveRate, paid_amount_uzs: "0", payment_method: "CASH", date: today, notes: s("notes") }]);
    } else if (activeViewKey === "housing:house_payment") {
      setHousePayRows([{ house_purchase: s("house_purchase"), amount: s("amount"), currency: (doc.currency as Currency) || effectiveCurrency, exchange_rate: s("exchange_rate") || effectiveRate, payment_method: (doc.payment_method as PaymentMethod) || "CASH", date: today, notes: s("notes") }]);
    } else if (activeViewKey === "housing:allowance") {
      setAllowanceRows([{ project: s("project"), house_purchase: s("house_purchase"), recipient_name: s("recipient_name"), recipient_phone: s("recipient_phone"), period_month: today.slice(0, 7), amount: s("amount"), currency: (doc.currency as Currency) || effectiveCurrency, exchange_rate: s("exchange_rate") || effectiveRate, payment_method: (doc.payment_method as PaymentMethod) || "CASH", date: today, notes: s("notes") }]);
    } else if (activeViewKey === "revenue") {
      setRevenueDoc({ project: s("project"), date: today, currency: (doc.currency as Currency) || effectiveCurrency, exchange_rate: s("exchange_rate") || effectiveRate, payment_method: (doc.payment_method as PaymentMethod) || "CASH", notes: s("notes") });
      setRevenueRows([{ source_type: s("source_type") || "APARTMENT_SALE", payer_name: s("payer_name"), apartment_info: s("apartment_info"), amount: s("amount") }]);
    }
    addToast("info", "Hujjat nusxasi yangi shaklga ko'chirildi.");
    goToNewForm();
  };

  // Row readiness counts
  const readyIncome = incomeRows.filter((r) => r.material || r.quantity || r.unit_price).length;
  const readyExpense = expenseRows.filter((r) => r.material || r.quantity).length;
  const readyTransfer = transferRows.filter((r) => r.material || r.quantity).length;
  const readyPayment = paymentRows.filter((r) => r.supplier || r.amount).length;
  const readyPayroll = payrollRows.filter((r) => r.worker_or_brigade_name || r.accrued_amount_uzs || r.paid_amount_uzs).length;
  const readyExtra = extraRows.filter((r) => r.title || r.amount).length;
  const readyHouse = houseRows.filter((r) => r.owner_name || r.house_address || r.agreed_price).length;
  const readyHousePay = housePayRows.filter((r) => r.house_purchase || r.amount).length;
  const readyAllowance = allowanceRows.filter((r) => r.recipient_name || r.house_purchase || r.amount).length;
  const readyRevenue = revenueRows.filter((r) => r.payer_name || r.amount).length;

  // Live sheet footer totals
  const incTotalSum = useMemo(
    () =>
      incomeRows.reduce(
        (s, r) => s + Number(r.quantity || 0) * calcUzs(r.unit_price, incomeDoc.currency, incomeDoc.exchange_rate),
        0
      ),
    [incomeRows, incomeDoc.currency, incomeDoc.exchange_rate]
  );
  const incPaidSum = Number(incomeDoc.paid_amount_uzs || 0);
  const payTotalSum = useMemo(
    () => paymentRows.reduce((s, r) => s + calcUzs(r.amount, paymentDoc.currency, paymentDoc.exchange_rate), 0),
    [paymentRows, paymentDoc.currency, paymentDoc.exchange_rate]
  );
  const prAccruedSum = useMemo(
    () => payrollRows.reduce((s, r) => s + Number(r.accrued_amount_uzs || 0), 0),
    [payrollRows]
  );
  const prPaidSum = useMemo(
    () => payrollRows.reduce((s, r) => s + Number(r.paid_amount_uzs || 0), 0),
    [payrollRows]
  );
  const extTotalSum = useMemo(
    () => extraRows.reduce((s, r) => s + calcUzs(r.amount, extraDoc.currency, extraDoc.exchange_rate), 0),
    [extraRows, extraDoc.currency, extraDoc.exchange_rate]
  );
  const revTotalSum = useMemo(
    () => revenueRows.reduce((s, r) => s + calcUzs(r.amount, revenueDoc.currency, revenueDoc.exchange_rate), 0),
    [revenueRows, revenueDoc.currency, revenueDoc.exchange_rate]
  );

  return (
    <div className="space-y-4">
      {/* Header + 1C/Excel Tabs */}
      <div className="surface-card px-3.5 py-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[17px] font-bold text-slate-900">
              Kirim / Chiqim — 1C Hujjat va Excel Jadval Rejimi
            </h1>
            <p className="text-[12px] text-slate-600">
              Yuqori sarlavhadan umumiy ma&apos;lumotlarni bir marta tanlang, jadval kataklarida esa izlab tanlab kiriting.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === "form" && openedDocId === null && categoryFilter && (
              <button
                type="button"
                onClick={() => goToNewForm(tab)}
                aria-label={`${categoryFilter} kategoriya filtrini tozalash`}
                className="min-h-[26px] px-2.5 py-1 rounded-[5px] border border-emerald-300 bg-emerald-50 text-[#107C41] text-[11.5px] font-semibold hover:bg-emerald-100"
              >
                Kategoriya: {categoryFilter} ×
              </button>
            )}
            {restoredNotice && viewMode === "form" && openedDocId === null && (
              <span className="px-2.5 py-1 rounded-[5px] border border-amber-400 bg-amber-50 text-amber-900 text-[11.5px] font-medium">
                Tugallanmagan qoralama tiklandi
              </span>
            )}
            <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-[#F1F5F9] p-0.5" role="group" aria-label="1C shakl rejimi">
              <button
                type="button"
                onClick={() => goToList()}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-semibold ${
                  viewMode === "list" ? "bg-[#107C41] text-white" : "text-slate-700 hover:text-slate-900"
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ro&apos;yxat (Forma spiska)</span>
              </button>
              <button
                type="button"
                onClick={() => goToNewForm()}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[12px] font-semibold ${
                  viewMode === "form" && openedDocId === null
                    ? "bg-[#107C41] text-white"
                    : "text-slate-700 hover:text-slate-900"
                }`}
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Yangi hujjat ({TAB_LABELS.find(([k]) => k === tab)?.[1]})</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#E2E8F0]" role="tablist" aria-label="Hujjat jurnallari">
          {TAB_LABELS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => goToList(key)}
              className={tab === key ? "excel-btn-primary text-[12.5px]" : "excel-btn-secondary text-[12.5px]"}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* FORMA SPISKA (Journal List View) */}
      {viewMode === "list" && (
        <DeskRecentSheet
          tab={tab}
          payrollMode={payrollMode}
          housingSub={housingSub}
          onOpenDoc={goToDoc}
          onCreateNew={() => goToNewForm()}
          subHeader={
            tab === "payroll" ? (
              <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5" role="radiogroup" aria-label="Xarajat jurnali">
                <button
                  type="button"
                  role="radio"
                  aria-checked={payrollMode === "payroll"}
                  onClick={() => setPayrollMode("payroll")}
                  className={`px-2 py-0.5 rounded text-[11.5px] font-semibold ${
                    payrollMode === "payroll" ? "bg-[#107C41] text-white" : "text-slate-700"
                  }`}
                >
                  Ishchilar haqi
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={payrollMode === "extra"}
                  onClick={() => setPayrollMode("extra")}
                  className={`px-2 py-0.5 rounded text-[11.5px] font-semibold ${
                    payrollMode === "extra" ? "bg-[#107C41] text-white" : "text-slate-700"
                  }`}
                >
                  Qo&apos;shimcha xarajat
                </button>
              </div>
            ) : tab === "housing" ? (
              <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5" role="radiogroup" aria-label="Uylar jurnali">
                {(
                  [
                    ["house_purchase", "Sotib olingan uy"],
                    ["house_payment", "Uyga bo'lib to'lash"],
                    ["allowance", "Kvartira puli"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={housingSub === k}
                    onClick={() => setHousingSub(k)}
                    className={`px-2 py-0.5 rounded text-[11.5px] font-semibold ${
                      housingSub === k ? "bg-[#107C41] text-white" : "text-slate-700"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />
      )}

      {/* FORMA ELEMENTA (Opened Existing 1C Document) */}
      {viewMode === "form" && openedDocId !== null && (
        <DeskDocumentView
          viewKey={activeViewKey}
          docId={openedDocId}
          onBackToList={() => goToList()}
          onCopyAsNew={handleCopyAsNew}
        />
      )}

      {/* 1. KIRIM SHEET */}
      {viewMode === "form" && openedDocId === null && tab === "income" && (
        <ExcelSheetFrame
          title="Mahsulot kirimi (1C Hujjat + Excel jadval)"
          rowCount={incomeRows.length}
          readyCount={readyIncome}
          saving={saving}
          error={error}
          onAddRow={incOps.addRows}
          onClear={incOps.clear}
          onBackToList={() => goToList()}
          onSubmit={(e) => {
            e.preventDefault();
            submitAtomicDoc({
              endpoint: "/warehouse/incomes/batch/",
              rows: incomeRows,
              isTouched: (r) => Boolean(r.material || r.supplier || r.quantity || r.unit_price || r.invoice_number),
              validate: (activeRows) => {
                if (!incomeDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
                if (!incomeDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
                if (incomeDoc.currency === "USD" && !(Number(incomeDoc.exchange_rate) > 0)) return "Hujjat sarlavhasi: USD kursini kiriting.";
                let tot = 0;
                for (let i = 0; i < activeRows.length; i++) {
                  const r = activeRows[i];
                  if (!r.material) return `${i + 1}-qator: Materialni tanlang.`;
                  if (!r.supplier) return `${i + 1}-qator: Yetkazib beruvchini tanlang.`;
                  if (!(Number(r.quantity) > 0)) return `${i + 1}-qator: Miqdor 0 dan katta bo'lishi kerak.`;
                  if (r.unit_price === "" || Number(r.unit_price) < 0) return `${i + 1}-qator: Birlik narxini kiriting.`;
                  tot += Number(r.quantity) * calcUzs(r.unit_price, incomeDoc.currency, incomeDoc.exchange_rate);
                }
                const paid = Number(incomeDoc.paid_amount_uzs || 0);
                if (paid < 0) return "To'langan summa manfiy bo'lishi mumkin emas.";
                if (paid > Math.round(tot * 100) / 100) return "To'langan summa hujjat jami summasidan katta bo'lishi mumkin emas.";
                return null;
              },
              buildPayload: (activeRows) => ({
                project: Number(incomeDoc.project),
                date: incomeDoc.date,
                currency: incomeDoc.currency,
                exchange_rate: incomeDoc.currency === "USD" ? incomeDoc.exchange_rate : "1.00",
                payment_method: incomeDoc.payment_method,
                paid_amount_uzs: incomeDoc.paid_amount_uzs || "0.00",
                notes: incomeDoc.notes,
                items: activeRows.map((r) => {
                  const mat = matList.find((m) => String(m.id) === r.material);
                  const isCustomUnit = Boolean(r.input_unit && mat && r.input_unit !== mat.unit);
                  if (isCustomUnit) {
                    return {
                      material: Number(r.material),
                      supplier: Number(r.supplier),
                      input_unit: r.input_unit,
                      input_quantity: r.quantity,
                      input_unit_price: r.unit_price,
                      size_spec: mat?.category_code === "PLITA" ? r.size_spec : "",
                      invoice_number: r.invoice_number,
                    };
                  }
                  return {
                    material: Number(r.material),
                    supplier: Number(r.supplier),
                    quantity: r.quantity,
                    secondary_quantity: mat?.secondary_unit && r.secondary_quantity ? r.secondary_quantity : null,
                    size_spec: mat?.category_code === "PLITA" ? r.size_spec : "",
                    unit_price: r.unit_price,
                    invoice_number: r.invoice_number,
                  };
                }),
              }),
              clearFn: incOps.clear,
              successNoun: "kirim qatori",
            });
          }}
          docHeader={
            <OneCHeaderStrip
              idPrefix="kirim-doc"
              projectOptions={projectOptions}
              project={incomeDoc.project}
              onProject={(v) => incOps.updateHeader({ project: v })}
              date={incomeDoc.date}
              onDate={(v) => incOps.updateHeader({ date: v })}
              currency={incomeDoc.currency}
              exchangeRate={incomeDoc.exchange_rate}
              onCurrency={(v) => incOps.updateHeader({ currency: v })}
              onExchangeRate={(v) => incOps.updateHeader({ exchange_rate: v })}
              paymentMethod={incomeDoc.payment_method}
              onPaymentMethod={(v) => incOps.updateHeader({ payment_method: v })}
              notes={incomeDoc.notes}
              onNotes={(v) => incOps.updateHeader({ notes: v })}
              extraControls={
                <div>
                  <label htmlFor="kirim-doc-paid" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    To&apos;landi (UZS)
                  </label>
                  <div className="flex items-stretch">
                    <NumericInput
                      id="kirim-doc-paid"
                      mode="currency"
                      min={0}
                      value={incomeDoc.paid_amount_uzs}
                      onValueChange={(v) => incOps.updateHeader({ paid_amount_uzs: v })}
                      className="excel-input py-1.5 text-[12.5px] text-right bg-white rounded-r-none min-w-0 flex-1 w-auto"
                    />
                    <button
                      type="button"
                      onClick={() => incOps.updateHeader({ paid_amount_uzs: String(Math.round(incTotalSum * 100) / 100) })}
                      className="px-2 text-[11px] font-semibold text-[#107C41] bg-white border border-l-0 border-[#CBD5E1] hover:bg-emerald-50 shrink-0"
                    >
                      To&apos;liq
                    </button>
                    <button
                      type="button"
                      onClick={() => incOps.updateHeader({ paid_amount_uzs: "0" })}
                      className="min-w-[28px] px-2.5 text-[11px] text-slate-600 bg-white border border-l-0 border-[#CBD5E1] rounded-r-[5px] hover:bg-slate-100 shrink-0"
                    >
                      0
                    </button>
                  </div>
                </div>
              }
            />
          }
        >
          <thead>
            <tr>
              <th className="w-9 text-center">№</th>
              <th className="min-w-[215px]">Material *</th>
              <th className="min-w-[185px]">Yetkazib beruvchi *</th>
              <th className="min-w-[105px] text-right">Miqdor *</th>
              <th className="min-w-[115px]">Qo&apos;sh. / Razmer</th>
              <th className="min-w-[130px] text-right">Birlik narxi ({incomeDoc.currency}) *</th>
              <th className="min-w-[135px] text-right">Jami (UZS)</th>
              <th className="min-w-[105px]">Nakladnoy</th>
              <th className="w-16 text-center">Amal</th>
            </tr>
          </thead>
          <tbody>
            {incomeRows.map((row, idx) => {
              const mat = matList.find((m) => String(m.id) === row.material);
              const unitUzs = calcUzs(row.unit_price, incomeDoc.currency, incomeDoc.exchange_rate);
              const totalUzs = Math.round(Number(row.quantity || 0) * unitUzs * 100) / 100;
              return (
                <tr key={idx}>
                  <td className="excel-row-num">{idx + 1}</td>
                  <td>
                    <SearchableSelect
                      ariaLabel={`Material (${idx + 1}-qator)`}
                      value={row.material}
                      onChange={(v) => {
                        const nextMat = matList.find((m) => String(m.id) === v);
                        incOps.updateRow(idx, {
                          material: v,
                          input_unit: nextMat?.unit ?? "",
                          secondary_quantity: calcSecondary(row.quantity, nextMat),
                          size_spec: "",
                        });
                      }}
                      options={materialOptions}
                      searchPlaceholder="Material izlash..."
                    />
                  </td>
                  <td>
                    <SearchableSelect
                      ariaLabel={`Yetkazib beruvchi (${idx + 1}-qator)`}
                      value={row.supplier}
                      onChange={(v) => incOps.updateRow(idx, { supplier: v })}
                      options={supplierOptions}
                      searchPlaceholder="Yetkazib beruvchi..."
                    />
                  </td>
                  <td>
                    {renderQtyUnitCell({
                      mat,
                      value: row.quantity,
                      inputUnit: row.input_unit,
                      ariaLabel: `Miqdor (${idx + 1}-qator)`,
                      unitAriaLabel: `Kirim birligi (${idx + 1}-qator)`,
                      onQtyChange: (v) => {
                        const isBase = !row.input_unit || row.input_unit === mat?.unit;
                        const autoSec = isBase ? calcSecondary(v, mat) : row.secondary_quantity;
                        incOps.updateRow(idx, {
                          quantity: v,
                          ...(isBase && (autoSec || (mat && Number(mat.secondary_per_unit) > 0))
                            ? { secondary_quantity: autoSec }
                            : {}),
                        });
                      },
                      onUnitChange: (nextUnit) => {
                        const opts = getAvailableInputUnits(mat);
                        const prevFactor = opts.find((o) => o.unit === (row.input_unit || mat?.unit))?.factorToBase ?? 1;
                        const nextFactor = opts.find((o) => o.unit === nextUnit)?.factorToBase ?? 1;
                        const curQ = Number(row.quantity || 0);
                        const nextQty = curQ > 0 ? String(Math.round(((curQ * prevFactor) / nextFactor) * 100) / 100) : row.quantity;
                        const curP = Number(row.unit_price || 0);
                        const nextPrice = row.unit_price !== "" && curP > 0 ? String(Math.round(((curP / prevFactor) * nextFactor) * 100) / 100) : row.unit_price;
                        incOps.updateRow(idx, {
                          input_unit: nextUnit,
                          quantity: nextQty,
                          unit_price: nextPrice,
                          secondary_quantity: nextUnit === mat?.unit ? calcSecondary(nextQty, mat) : "",
                        });
                      },
                    })}
                  </td>
                  <td>
                    {renderSecondaryOrPreviewCell({
                      mat,
                      quantity: row.quantity,
                      secondaryQuantity: row.secondary_quantity,
                      inputUnit: row.input_unit,
                      sizeSpec: row.size_spec,
                      idx,
                      onSecondaryChange: (v) => {
                        const autoPrimary = calcPrimary(v, mat);
                        incOps.updateRow(idx, {
                          secondary_quantity: v,
                          ...(autoPrimary ? { quantity: autoPrimary } : {}),
                        });
                      },
                      onSizeSpecChange: (v) => incOps.updateRow(idx, { size_spec: v }),
                    })}
                  </td>
                  <td>
                    <div className="flex items-center">
                      <NumericInput
                        aria-label={`Birlik narxi (${idx + 1}-qator)`}
                        mode="currency"
                        min={0}
                        placeholder="0"
                        value={row.unit_price}
                        onValueChange={(v) => incOps.updateRow(idx, { unit_price: v })}
                        className="excel-cell-input text-right"
                      />
                      {(row.input_unit || mat?.unit) && (
                        <span className="px-1 text-[10.5px] text-slate-500 shrink-0 whitespace-nowrap">
                          /{row.input_unit || mat?.unit}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2 text-right font-bold tabular-nums bg-[#F8FAFC] whitespace-nowrap">
                    {formatMoney(totalUzs)}
                  </td>
                  <td>
                    <input
                      aria-label={`Hujjat raqami (${idx + 1}-qator)`}
                      type="text"
                      placeholder="№"
                      value={row.invoice_number}
                      onChange={(e) => incOps.updateRow(idx, { invoice_number: e.target.value })}
                      className="excel-cell-input"
                    />
                  </td>
                  <td>
                    <RowActionButtons
                      rowIndex={idx}
                      canDelete={incomeRows.length > 1}
                      onDuplicate={() => incOps.duplicateRow(idx)}
                      onDelete={() => incOps.removeRow(idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>HUJJAT JAMI:</td>
              <td className="num-cell">{formatMoney(incTotalSum)}</td>
              <td colSpan={2} className="text-[11.5px] whitespace-nowrap">
                <span className="text-[#15803D] font-semibold">To&apos;landi: {formatMoney(incPaidSum)}</span>
                {" · "}
                <span className="text-[#B91C1C] font-semibold">Qarz: {formatMoney(incTotalSum - incPaidSum)} UZS</span>
              </td>
            </tr>
          </tfoot>
        </ExcelSheetFrame>
      )}

      {/* 2. SARF SHEET */}
      {viewMode === "form" && openedDocId === null && tab === "expense" && (
        <ExcelSheetFrame
          title="Material sarfi — Obyekt omboridan chiqim (1C Hujjat + Excel jadval)"
          rowCount={expenseRows.length}
          readyCount={readyExpense}
          saving={saving}
          error={error}
          onAddRow={expOps.addRows}
          onClear={expOps.clear}
          onBackToList={() => goToList()}
          onSubmit={(e) => {
            e.preventDefault();
            submitAtomicDoc({
              endpoint: "/warehouse/expenses/batch/",
              rows: expenseRows,
              isTouched: (r) => Boolean(r.material || r.quantity || r.block_or_floor),
              validate: (activeRows) => {
                if (!expenseDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
                if (!expenseDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
                for (let i = 0; i < activeRows.length; i++) {
                  const r = activeRows[i];
                  if (!r.material) return `${i + 1}-qator: Materialni tanlang.`;
                  if (!(Number(r.quantity) > 0)) return `${i + 1}-qator: Miqdor 0 dan katta bo'lishi kerak.`;
                }
                return null;
              },
              buildPayload: (activeRows) => ({
                project: Number(expenseDoc.project),
                date: expenseDoc.date,
                notes: expenseDoc.notes,
                items: activeRows.map((r) => {
                  const mat = matList.find((m) => String(m.id) === r.material);
                  if (r.input_unit && mat && r.input_unit !== mat.unit) {
                    return {
                      material: Number(r.material),
                      input_unit: r.input_unit,
                      input_quantity: r.quantity,
                      block_or_floor: r.block_or_floor,
                    };
                  }
                  return {
                    material: Number(r.material),
                    quantity: r.quantity,
                    secondary_quantity: r.secondary_quantity || null,
                    block_or_floor: r.block_or_floor,
                  };
                }),
              }),
              clearFn: expOps.clear,
              successNoun: "sarf qatori",
            });
          }}
          docHeader={
            <OneCHeaderStrip
              idPrefix="sarf-doc"
              projectOptions={projectOptions}
              project={expenseDoc.project}
              onProject={(v) => expOps.updateHeader({ project: v })}
              date={expenseDoc.date}
              onDate={(v) => expOps.updateHeader({ date: v })}
              notes={expenseDoc.notes}
              onNotes={(v) => expOps.updateHeader({ notes: v })}
            />
          }
        >
          <thead>
            <tr>
              <th className="w-9 text-center">№</th>
              <th className="min-w-[240px]">Material *</th>
              <th className="min-w-[130px]">Ombor qoldig&apos;i</th>
              <th className="min-w-[125px] text-right">Sarf miqdori *</th>
              <th className="min-w-[125px] text-right">Hisob (tonna/kub)</th>
              <th className="min-w-[175px]">Blok / Qavat</th>
              <th className="w-16 text-center">Amal</th>
            </tr>
          </thead>
          <tbody>
            {expenseRows.map((row, idx) => {
              const mat = matList.find((m) => String(m.id) === row.material);
              const stk = currentStockLookup(expenseDoc.project, row.material);
              return (
                <tr key={idx}>
                  <td className="excel-row-num">{idx + 1}</td>
                  <td>
                    <SearchableSelect
                      ariaLabel={`Material (${idx + 1}-qator)`}
                      value={row.material}
                      onChange={(v) => {
                        const nextMat = matList.find((m) => String(m.id) === v);
                        expOps.updateRow(idx, {
                          material: v,
                          input_unit: nextMat?.unit ?? "",
                          secondary_quantity: calcSecondary(row.quantity, nextMat),
                        });
                      }}
                      options={materialOptions}
                      searchPlaceholder="Material izlash..."
                    />
                  </td>
                  <td className="px-2 font-semibold tabular-nums text-[#107C41] bg-[#F8FAFC] whitespace-nowrap">
                    {stk ? `${formatQty(stk.quantity_remaining)} ${stk.material_unit}` : "0"}
                  </td>
                  <td>
                    {renderQtyUnitCell({
                      mat,
                      value: row.quantity,
                      inputUnit: row.input_unit,
                      ariaLabel: `Sarflangan miqdor (${idx + 1}-qator)`,
                      unitAriaLabel: `Sarf birligi (${idx + 1}-qator)`,
                      onQtyChange: (v) => {
                        const isBase = !row.input_unit || row.input_unit === mat?.unit;
                        const autoSec = isBase ? calcSecondary(v, mat) : row.secondary_quantity;
                        expOps.updateRow(idx, {
                          quantity: v,
                          ...(isBase && (autoSec || (mat && Number(mat.secondary_per_unit) > 0))
                            ? { secondary_quantity: autoSec }
                            : {}),
                        });
                      },
                      onUnitChange: (nextUnit) => {
                        const opts = getAvailableInputUnits(mat);
                        const prevFactor = opts.find((o) => o.unit === (row.input_unit || mat?.unit))?.factorToBase ?? 1;
                        const nextFactor = opts.find((o) => o.unit === nextUnit)?.factorToBase ?? 1;
                        const curQ = Number(row.quantity || 0);
                        const nextQty = curQ > 0 ? String(Math.round(((curQ * prevFactor) / nextFactor) * 100) / 100) : row.quantity;
                        expOps.updateRow(idx, {
                          input_unit: nextUnit,
                          quantity: nextQty,
                          secondary_quantity: nextUnit === mat?.unit ? calcSecondary(nextQty, mat) : "",
                        });
                      },
                    })}
                  </td>
                  <td>
                    {renderSecondaryOrPreviewCell({
                      mat,
                      quantity: row.quantity,
                      secondaryQuantity: row.secondary_quantity,
                      inputUnit: row.input_unit,
                      idx,
                      onSecondaryChange: (v) => {
                        const autoPrimary = calcPrimary(v, mat);
                        expOps.updateRow(idx, {
                          secondary_quantity: v,
                          ...(autoPrimary ? { quantity: autoPrimary } : {}),
                        });
                      },
                    })}
                  </td>
                  <td>
                    <input
                      aria-label={`Blok / Qavat (${idx + 1}-qator)`}
                      type="text"
                      placeholder="A-blok, 5-qavat"
                      value={row.block_or_floor}
                      onChange={(e) => expOps.updateRow(idx, { block_or_floor: e.target.value })}
                      className="excel-cell-input"
                    />
                  </td>
                  <td>
                    <RowActionButtons
                      rowIndex={idx}
                      canDelete={expenseRows.length > 1}
                      onDuplicate={() => expOps.duplicateRow(idx)}
                      onDelete={() => expOps.removeRow(idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </ExcelSheetFrame>
      )}

      {/* 3. KO'CHIRISH SHEET */}
      {viewMode === "form" && openedDocId === null && tab === "transfer" && (
        <ExcelSheetFrame
          title="Obyektlararo material ko'chirish (1C Hujjat + Excel jadval)"
          rowCount={transferRows.length}
          readyCount={readyTransfer}
          saving={saving}
          error={error}
          onAddRow={trOps.addRows}
          onClear={trOps.clear}
          onBackToList={() => goToList()}
          onSubmit={(e) => {
            e.preventDefault();
            submitAtomicDoc({
              endpoint: "/warehouse/transfers/batch/",
              rows: transferRows,
              isTouched: (r) => Boolean(r.material || r.quantity),
              validate: (activeRows) => {
                if (!transferDoc.from_project) return "Hujjat sarlavhasi: Manba loyihani tanlang.";
                if (!transferDoc.to_project) return "Hujjat sarlavhasi: Qabul qiluvchi loyihani tanlang.";
                if (transferDoc.from_project === transferDoc.to_project) return "Bir xil loyihaga ko'chirib bo'lmaydi.";
                if (!transferDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
                for (let i = 0; i < activeRows.length; i++) {
                  const r = activeRows[i];
                  if (!r.material) return `${i + 1}-qator: Materialni tanlang.`;
                  if (!(Number(r.quantity) > 0)) return `${i + 1}-qator: Miqdor 0 dan katta bo'lishi kerak.`;
                }
                return null;
              },
              buildPayload: (activeRows) => ({
                from_project: Number(transferDoc.from_project),
                to_project: Number(transferDoc.to_project),
                date: transferDoc.date,
                notes: transferDoc.notes,
                items: activeRows.map((r) => {
                  const mat = matList.find((m) => String(m.id) === r.material);
                  if (r.input_unit && mat && r.input_unit !== mat.unit) {
                    return {
                      material: Number(r.material),
                      input_unit: r.input_unit,
                      input_quantity: r.quantity,
                    };
                  }
                  return {
                    material: Number(r.material),
                    quantity: r.quantity,
                    secondary_quantity: r.secondary_quantity || null,
                  };
                }),
              }),
              clearFn: trOps.clear,
              successNoun: "ko'chirish qatori",
            });
          }}
          docHeader={
            <div className="px-3.5 py-2.5 bg-[#F1F5F9] border-b border-[#CBD5E1] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
              <div>
                <label htmlFor="tr-from-proj" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Qaysi obyektdan *
                </label>
                <SearchableSelect
                  id="tr-from-proj"
                  ariaLabel="Qaysi obyektdan"
                  variant="form"
                  value={transferDoc.from_project}
                  onChange={(v) => trOps.updateHeader({ from_project: v })}
                  options={projectOptions}
                />
              </div>
              <div>
                <label htmlFor="tr-to-proj" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Qaysi obyektga *
                </label>
                <SearchableSelect
                  id="tr-to-proj"
                  ariaLabel="Qaysi obyektga"
                  variant="form"
                  value={transferDoc.to_project}
                  onChange={(v) => trOps.updateHeader({ to_project: v })}
                  options={projectOptions}
                />
              </div>
              <div>
                <label htmlFor="tr-doc-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Sana *
                </label>
                <input
                  id="tr-doc-date"
                  type="date"
                  value={transferDoc.date}
                  onChange={(e) => trOps.updateHeader({ date: e.target.value })}
                  className="excel-input py-1.5 text-[12.5px] bg-white w-full"
                />
              </div>
              <div>
                <label htmlFor="tr-doc-notes" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Izoh
                </label>
                <input
                  id="tr-doc-notes"
                  type="text"
                  placeholder="Hujjat izohi..."
                  value={transferDoc.notes}
                  onChange={(e) => trOps.updateHeader({ notes: e.target.value })}
                  className="excel-input py-1.5 text-[12.5px] bg-white w-full"
                />
              </div>
            </div>
          }
        >
          <thead>
            <tr>
              <th className="w-9 text-center">№</th>
              <th className="min-w-[240px]">Material *</th>
              <th className="min-w-[130px]">Manba qoldiq</th>
              <th className="min-w-[125px] text-right">Miqdor *</th>
              <th className="min-w-[125px] text-right">Hisob (tonna/kub)</th>
              <th className="w-16 text-center">Amal</th>
            </tr>
          </thead>
          <tbody>
            {transferRows.map((row, idx) => {
              const mat = matList.find((m) => String(m.id) === row.material);
              const stk = currentStockLookup(transferDoc.from_project, row.material);
              return (
                <tr key={idx}>
                  <td className="excel-row-num">{idx + 1}</td>
                  <td>
                    <SearchableSelect
                      ariaLabel={`Material (${idx + 1}-qator)`}
                      value={row.material}
                      onChange={(v) => {
                        const nextMat = matList.find((m) => String(m.id) === v);
                        trOps.updateRow(idx, {
                          material: v,
                          input_unit: nextMat?.unit ?? "",
                          secondary_quantity: calcSecondary(row.quantity, nextMat),
                        });
                      }}
                      options={materialOptions}
                      searchPlaceholder="Material izlash..."
                    />
                  </td>
                  <td className="px-2 font-semibold tabular-nums text-[#107C41] bg-[#F8FAFC] whitespace-nowrap">
                    {stk ? `${formatQty(stk.quantity_remaining)} ${stk.material_unit}` : "0"}
                  </td>
                  <td>
                    {renderQtyUnitCell({
                      mat,
                      value: row.quantity,
                      inputUnit: row.input_unit,
                      ariaLabel: `Miqdor (${idx + 1}-qator)`,
                      unitAriaLabel: `Ko'chirish birligi (${idx + 1}-qator)`,
                      onQtyChange: (v) => {
                        const isBase = !row.input_unit || row.input_unit === mat?.unit;
                        const autoSec = isBase ? calcSecondary(v, mat) : row.secondary_quantity;
                        trOps.updateRow(idx, {
                          quantity: v,
                          ...(isBase && (autoSec || (mat && Number(mat.secondary_per_unit) > 0))
                            ? { secondary_quantity: autoSec }
                            : {}),
                        });
                      },
                      onUnitChange: (nextUnit) => {
                        const opts = getAvailableInputUnits(mat);
                        const prevFactor = opts.find((o) => o.unit === (row.input_unit || mat?.unit))?.factorToBase ?? 1;
                        const nextFactor = opts.find((o) => o.unit === nextUnit)?.factorToBase ?? 1;
                        const curQ = Number(row.quantity || 0);
                        const nextQty = curQ > 0 ? String(Math.round(((curQ * prevFactor) / nextFactor) * 100) / 100) : row.quantity;
                        trOps.updateRow(idx, {
                          input_unit: nextUnit,
                          quantity: nextQty,
                          secondary_quantity: nextUnit === mat?.unit ? calcSecondary(nextQty, mat) : "",
                        });
                      },
                    })}
                  </td>
                  <td>
                    {renderSecondaryOrPreviewCell({
                      mat,
                      quantity: row.quantity,
                      secondaryQuantity: row.secondary_quantity,
                      inputUnit: row.input_unit,
                      idx,
                      onSecondaryChange: (v) => {
                        const autoPrimary = calcPrimary(v, mat);
                        trOps.updateRow(idx, {
                          secondary_quantity: v,
                          ...(autoPrimary ? { quantity: autoPrimary } : {}),
                        });
                      },
                    })}
                  </td>
                  <td>
                    <RowActionButtons
                      rowIndex={idx}
                      canDelete={transferRows.length > 1}
                      onDuplicate={() => trOps.duplicateRow(idx)}
                      onDelete={() => trOps.removeRow(idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </ExcelSheetFrame>
      )}

      {/* 4. TO'LOV SHEET */}
      {viewMode === "form" && openedDocId === null && tab === "payment" && (
        <ExcelSheetFrame
          title="Yetkazib beruvchiga qarz to'lash (1C Hujjat + Excel jadval)"
          rowCount={paymentRows.length}
          readyCount={readyPayment}
          saving={saving}
          error={error}
          onAddRow={payOps.addRows}
          onClear={payOps.clear}
          onBackToList={() => goToList()}
          onSubmit={(e) => {
            e.preventDefault();
            submitAtomicDoc({
              endpoint: "/finance/supplier-payments/batch/",
              rows: paymentRows,
              isTouched: (r) => Boolean(r.supplier || r.category || r.amount),
              validate: (activeRows) => {
                if (!paymentDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
                if (!paymentDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
                for (let i = 0; i < activeRows.length; i++) {
                  const r = activeRows[i];
                  if (!r.supplier) return `${i + 1}-qator: Yetkazib beruvchini tanlang.`;
                  if (!r.category) return `${i + 1}-qator: Kategoriyani tanlang.`;
                  if (!(Number(r.amount) > 0)) return `${i + 1}-qator: Summa 0 dan katta bo'lishi kerak.`;
                }
                return null;
              },
              buildPayload: (activeRows) => ({
                project: Number(paymentDoc.project),
                date: paymentDoc.date,
                currency: paymentDoc.currency,
                exchange_rate: paymentDoc.currency === "USD" ? paymentDoc.exchange_rate : "1.00",
                payment_method: paymentDoc.payment_method,
                notes: paymentDoc.notes,
                items: activeRows.map((r) => ({
                  supplier: Number(r.supplier),
                  category: Number(r.category),
                  amount: r.amount,
                })),
              }),
              clearFn: payOps.clear,
              successNoun: "to'lov qatori",
            });
          }}
          docHeader={
            <OneCHeaderStrip
              idPrefix="tolov-doc"
              projectOptions={projectOptions}
              project={paymentDoc.project}
              onProject={(v) => payOps.updateHeader({ project: v })}
              date={paymentDoc.date}
              onDate={(v) => payOps.updateHeader({ date: v })}
              currency={paymentDoc.currency}
              exchangeRate={paymentDoc.exchange_rate}
              onCurrency={(v) => payOps.updateHeader({ currency: v })}
              onExchangeRate={(v) => payOps.updateHeader({ exchange_rate: v })}
              paymentMethod={paymentDoc.payment_method}
              onPaymentMethod={(v) => payOps.updateHeader({ payment_method: v })}
              notes={paymentDoc.notes}
              onNotes={(v) => payOps.updateHeader({ notes: v })}
            />
          }
        >
          <thead>
            <tr>
              <th className="w-9 text-center">№</th>
              <th className="min-w-[215px]">Yetkazib beruvchi *</th>
              <th className="min-w-[180px]">Kategoriya *</th>
              <th className="min-w-[140px] text-right">Summa ({paymentDoc.currency}) *</th>
              <th className="min-w-[140px] text-right">Jami (UZS)</th>
              <th className="w-16 text-center">Amal</th>
            </tr>
          </thead>
          <tbody>
            {paymentRows.map((row, idx) => {
              const uzs = calcUzs(row.amount, paymentDoc.currency, paymentDoc.exchange_rate);
              return (
                <tr key={idx}>
                  <td className="excel-row-num">{idx + 1}</td>
                  <td>
                    <SearchableSelect
                      ariaLabel={`Yetkazib beruvchi (${idx + 1}-qator)`}
                      value={row.supplier}
                      onChange={(v) => payOps.updateRow(idx, { supplier: v })}
                      options={supplierOptions}
                      searchPlaceholder="Yetkazib beruvchi..."
                    />
                  </td>
                  <td>
                    <SearchableSelect
                      ariaLabel={`Kategoriya (${idx + 1}-qator)`}
                      value={row.category}
                      onChange={(v) => payOps.updateRow(idx, { category: v })}
                      options={categoryOptions}
                      searchPlaceholder="Kategoriya izlash..."
                    />
                  </td>
                  <td>
                    <NumericInput
                      aria-label={`To'lov summasi (${idx + 1}-qator)`}
                      mode="currency"
                      min={0.01}
                      placeholder="0"
                      value={row.amount}
                      onValueChange={(v) => payOps.updateRow(idx, { amount: v })}
                      className="excel-cell-input text-right"
                    />
                  </td>
                  <td className="px-2 text-right font-bold tabular-nums text-[#15803D] bg-[#F8FAFC] whitespace-nowrap">
                    {formatMoney(uzs)}
                  </td>
                  <td>
                    <RowActionButtons
                      rowIndex={idx}
                      canDelete={paymentRows.length > 1}
                      onDuplicate={() => payOps.duplicateRow(idx)}
                      onDelete={() => payOps.removeRow(idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>HUJJAT JAMI:</td>
              <td className="num-cell text-[#15803D]">{formatMoney(payTotalSum)}</td>
              <td />
            </tr>
          </tfoot>
        </ExcelSheetFrame>
      )}

      {/* 5. ISH HAQI / QO'SHIMCHA XARAJAT */}
      {viewMode === "form" && openedDocId === null && tab === "payroll" && payrollMode === "payroll" && (
        <ExcelSheetFrame
          title="Ishchilar haqi / Brigada to'lovi (1C Hujjat + Excel jadval)"
          subHeader={
            <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5" role="radiogroup" aria-label="Xarajat turi">
              <button
                type="button"
                role="radio"
                aria-checked={true}
                onClick={() => setPayrollMode("payroll")}
                className="px-2.5 py-1 rounded text-[11.5px] font-semibold bg-[#107C41] text-white"
              >
                Ishchilar haqi
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={false}
                onClick={() => setPayrollMode("extra")}
                className="px-2.5 py-1 rounded text-[11.5px] font-semibold text-slate-700"
              >
                Qo&apos;shimcha xarajat
              </button>
            </div>
          }
          rowCount={payrollRows.length}
          readyCount={readyPayroll}
          saving={saving}
          error={error}
          onAddRow={prOps.addRows}
          onClear={prOps.clear}
          onBackToList={() => goToList()}
          onSubmit={(e) => {
            e.preventDefault();
            submitAtomicDoc({
              endpoint: "/finance/payroll/batch/",
              rows: payrollRows,
              isTouched: (r) => Boolean(r.worker_or_brigade_name || r.accrued_amount_uzs || r.paid_amount_uzs),
              validate: (activeRows) => {
                if (!payrollDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
                if (!payrollDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
                for (let i = 0; i < activeRows.length; i++) {
                  const r = activeRows[i];
                  if (!r.worker_or_brigade_name.trim()) return `${i + 1}-qator: Ishchi yoki brigada nomini kiriting.`;
                  if (!(Number(r.accrued_amount_uzs || 0) > 0 || Number(r.paid_amount_uzs || 0) > 0)) {
                    return `${i + 1}-qator: Hisoblangan yoki berilgan pulni kiriting.`;
                  }
                }
                return null;
              },
              buildPayload: (activeRows) => ({
                project: Number(payrollDoc.project),
                date: payrollDoc.date,
                payment_method: payrollDoc.payment_method,
                notes: payrollDoc.notes,
                items: activeRows.map((r) => ({
                  worker_or_brigade_name: r.worker_or_brigade_name,
                  work_description: r.work_description,
                  accrued_amount_uzs: r.accrued_amount_uzs || "0.00",
                  paid_amount_uzs: r.paid_amount_uzs || "0.00",
                  currency: "UZS",
                  exchange_rate: "1.00",
                })),
              }),
              clearFn: prOps.clear,
              successNoun: "ish haqi qatori",
            });
          }}
          docHeader={
            <OneCHeaderStrip
              idPrefix="payroll-doc"
              projectOptions={projectOptions}
              project={payrollDoc.project}
              onProject={(v) => prOps.updateHeader({ project: v })}
              date={payrollDoc.date}
              onDate={(v) => prOps.updateHeader({ date: v })}
              paymentMethod={payrollDoc.payment_method}
              onPaymentMethod={(v) => prOps.updateHeader({ payment_method: v })}
              cashFirst
              notes={payrollDoc.notes}
              onNotes={(v) => prOps.updateHeader({ notes: v })}
            />
          }
        >
          <thead>
            <tr>
              <th className="w-9 text-center">№</th>
              <th className="min-w-[200px]">Ishchi / Brigada *</th>
              <th className="min-w-[180px]">Bajarilgan ish</th>
              <th className="min-w-[135px] text-right">Hisoblangan (UZS)</th>
              <th className="min-w-[135px] text-right">Berilgan (UZS)</th>
              <th className="min-w-[125px] text-right">Qarz (UZS)</th>
              <th className="w-16 text-center">Amal</th>
            </tr>
          </thead>
          <tbody>
            {payrollRows.map((row, idx) => {
              const debt = Number(row.accrued_amount_uzs || 0) - Number(row.paid_amount_uzs || 0);
              return (
                <tr key={idx}>
                  <td className="excel-row-num">{idx + 1}</td>
                  <td>
                    <input
                      aria-label={`Ishchi / Brigada (${idx + 1}-qator)`}
                      type="text"
                      placeholder="Usta Baxtiyor brigadasi"
                      value={row.worker_or_brigade_name}
                      onChange={(e) => prOps.updateRow(idx, { worker_or_brigade_name: e.target.value })}
                      className="excel-cell-input"
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Bajarilgan ish (${idx + 1}-qator)`}
                      type="text"
                      placeholder="G'isht terish..."
                      value={row.work_description}
                      onChange={(e) => prOps.updateRow(idx, { work_description: e.target.value })}
                      className="excel-cell-input"
                    />
                  </td>
                  <td>
                    <NumericInput
                      aria-label={`Hisoblangan (${idx + 1}-qator)`}
                      mode="currency"
                      min={0}
                      placeholder="0"
                      value={row.accrued_amount_uzs}
                      onValueChange={(v) => prOps.updateRow(idx, { accrued_amount_uzs: v })}
                      className="excel-cell-input text-right"
                    />
                  </td>
                  <td>
                    <NumericInput
                      aria-label={`Berilgan pul (${idx + 1}-qator)`}
                      mode="currency"
                      min={0}
                      placeholder="0"
                      value={row.paid_amount_uzs}
                      onValueChange={(v) => prOps.updateRow(idx, { paid_amount_uzs: v })}
                      className="excel-cell-input text-right"
                    />
                  </td>
                  <td className={`px-2 text-right font-semibold tabular-nums bg-[#F8FAFC] ${debt > 0 ? "text-[#B91C1C]" : "text-slate-600"}`}>
                    {formatMoney(debt)}
                  </td>
                  <td>
                    <RowActionButtons
                      rowIndex={idx}
                      canDelete={payrollRows.length > 1}
                      onDuplicate={() => prOps.duplicateRow(idx)}
                      onDelete={() => prOps.removeRow(idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}>HUJJAT JAMI:</td>
              <td className="num-cell">{formatMoney(prAccruedSum)}</td>
              <td className="num-cell text-[#15803D]">{formatMoney(prPaidSum)}</td>
              <td className="num-cell text-[#B91C1C]">{formatMoney(prAccruedSum - prPaidSum)}</td>
              <td />
            </tr>
          </tfoot>
        </ExcelSheetFrame>
      )}

      {viewMode === "form" && openedDocId === null && tab === "payroll" && payrollMode === "extra" && (
        <ExcelSheetFrame
          title="Qo'shimcha va kunlik xarajatlar (1C Hujjat + Excel jadval)"
          subHeader={
            <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5" role="radiogroup" aria-label="Xarajat turi">
              <button
                type="button"
                role="radio"
                aria-checked={false}
                onClick={() => setPayrollMode("payroll")}
                className="px-2.5 py-1 rounded text-[11.5px] font-semibold text-slate-700"
              >
                Ishchilar haqi
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={true}
                onClick={() => setPayrollMode("extra")}
                className="px-2.5 py-1 rounded text-[11.5px] font-semibold bg-[#107C41] text-white"
              >
                Qo&apos;shimcha xarajat
              </button>
            </div>
          }
          rowCount={extraRows.length}
          readyCount={readyExtra}
          saving={saving}
          error={error}
          onAddRow={extOps.addRows}
          onClear={extOps.clear}
          onBackToList={() => goToList()}
          onSubmit={(e) => {
            e.preventDefault();
            submitAtomicDoc({
              endpoint: "/finance/expenses/batch/",
              rows: extraRows,
              isTouched: (r) => Boolean(r.title || r.amount),
              validate: (activeRows) => {
                if (!extraDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
                if (!extraDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
                for (let i = 0; i < activeRows.length; i++) {
                  const r = activeRows[i];
                  if (!r.title.trim()) return `${i + 1}-qator: Xarajat nomini kiriting.`;
                  if (!(Number(r.amount) > 0)) return `${i + 1}-qator: Summa 0 dan katta bo'lishi kerak.`;
                }
                return null;
              },
              buildPayload: (activeRows) => ({
                project: Number(extraDoc.project),
                date: extraDoc.date,
                currency: extraDoc.currency,
                exchange_rate: extraDoc.currency === "USD" ? extraDoc.exchange_rate : "1.00",
                payment_method: extraDoc.payment_method,
                notes: extraDoc.notes,
                items: activeRows.map((r) => ({
                  category: r.expense_category,
                  title: r.title,
                  amount: r.amount,
                })),
              }),
              clearFn: extOps.clear,
              successNoun: "xarajat qatori",
            });
          }}
          docHeader={
            <OneCHeaderStrip
              idPrefix="extra-doc"
              projectOptions={projectOptions}
              project={extraDoc.project}
              onProject={(v) => extOps.updateHeader({ project: v })}
              date={extraDoc.date}
              onDate={(v) => extOps.updateHeader({ date: v })}
              currency={extraDoc.currency}
              exchangeRate={extraDoc.exchange_rate}
              onCurrency={(v) => extOps.updateHeader({ currency: v })}
              onExchangeRate={(v) => extOps.updateHeader({ exchange_rate: v })}
              paymentMethod={extraDoc.payment_method}
              onPaymentMethod={(v) => extOps.updateHeader({ payment_method: v })}
              cashFirst
              notes={extraDoc.notes}
              onNotes={(v) => extOps.updateHeader({ notes: v })}
            />
          }
        >
          <thead>
            <tr>
              <th className="w-9 text-center">№</th>
              <th className="min-w-[170px]">Xarajat turi *</th>
              <th className="min-w-[230px]">Xarajat nomi *</th>
              <th className="min-w-[140px] text-right">Summa ({extraDoc.currency}) *</th>
              <th className="min-w-[140px] text-right">Jami (UZS)</th>
              <th className="w-16 text-center">Amal</th>
            </tr>
          </thead>
          <tbody>
            {extraRows.map((row, idx) => {
              const uzs = calcUzs(row.amount, extraDoc.currency, extraDoc.exchange_rate);
              return (
                <tr key={idx}>
                  <td className="excel-row-num">{idx + 1}</td>
                  <td>
                    <select
                      aria-label={`Xarajat turi (${idx + 1}-qator)`}
                      value={row.expense_category}
                      onChange={(e) => extOps.updateRow(idx, { expense_category: e.target.value })}
                      className="excel-cell-input"
                    >
                      <option value="EXTRA">Qo&apos;shimcha xarajatlar</option>
                      <option value="MACHINERY">Texnika</option>
                      <option value="LOGISTICS">Transport</option>
                      <option value="UTILITIES">Kommunal</option>
                      <option value="OTHER">Boshqa</option>
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label={`Xarajat nomi (${idx + 1}-qator)`}
                      type="text"
                      placeholder="Avtokran ijarasi..."
                      value={row.title}
                      onChange={(e) => extOps.updateRow(idx, { title: e.target.value })}
                      className="excel-cell-input"
                    />
                  </td>
                  <td>
                    <NumericInput
                      aria-label={`Summa (${idx + 1}-qator)`}
                      mode="currency"
                      min={0.01}
                      placeholder="0"
                      value={row.amount}
                      onValueChange={(v) => extOps.updateRow(idx, { amount: v })}
                      className="excel-cell-input text-right"
                    />
                  </td>
                  <td className="px-2 text-right font-bold tabular-nums text-[#B91C1C] bg-[#F8FAFC] whitespace-nowrap">
                    {formatMoney(uzs)}
                  </td>
                  <td>
                    <RowActionButtons
                      rowIndex={idx}
                      canDelete={extraRows.length > 1}
                      onDuplicate={() => extOps.duplicateRow(idx)}
                      onDelete={() => extOps.removeRow(idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>HUJJAT JAMI:</td>
              <td className="num-cell text-[#B91C1C]">{formatMoney(extTotalSum)}</td>
              <td />
            </tr>
          </tfoot>
        </ExcelSheetFrame>
      )}

      {/* 6. UYLAR / IJARA */}
      {viewMode === "form" && openedDocId === null && tab === "housing" && (() => {
        const subHeader = (
          <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5" role="radiogroup" aria-label="Uylar va ijara kiritish turi">
            {(
              [
                ["house_purchase", "Sotib olingan uy"],
                ["house_payment", "Uyga bo'lib to'lash"],
                ["allowance", "Kvartira puli"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={housingSub === k}
                onClick={() => setHousingSub(k)}
                className={`px-2 py-1 rounded text-[11.5px] font-semibold ${
                  housingSub === k ? "bg-[#107C41] text-white" : "text-slate-700"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        );

        if (housingSub === "house_purchase") {
          return (
            <ExcelSheetFrame
              title="Sotib olingan uylar (Excel kiritish)"
              subHeader={subHeader}
              rowCount={houseRows.length}
              readyCount={readyHouse}
              saving={saving}
              error={error}
              onAddRow={hpOps.addRows}
              onClear={hpOps.clear}
              onBackToList={() => goToList()}
              onSubmit={(e) => {
                e.preventDefault();
                submitBatch(
                  houseRows,
                  (r) => Boolean(r.owner_name || r.house_address || r.agreed_price || r.notes),
                  (r, n) => {
                    if (!r.project) return `${n}-qator: Loyihani tanlang.`;
                    if (!r.owner_name.trim()) return `${n}-qator: Uy egasini kiriting.`;
                    if (!r.house_address.trim()) return `${n}-qator: Uy manzilini kiriting.`;
                    if (!(Number(r.agreed_price) > 0)) return `${n}-qator: Kelishilgan narxni kiriting.`;
                    return null;
                  },
                  async (r) => {
                    await apiClient.post("/finance/house-purchases/", {
                      project: Number(r.project),
                      owner_name: r.owner_name,
                      owner_phone: r.owner_phone,
                      house_address: r.house_address,
                      cadastral_number: r.cadastral_number,
                      agreed_price: r.agreed_price,
                      currency: r.currency,
                      exchange_rate: r.currency === "USD" ? r.exchange_rate : "1.00",
                      paid_amount_uzs: r.paid_amount_uzs || "0.00",
                      payment_method: r.payment_method,
                      date: r.date,
                      notes: r.notes,
                    });
                  },
                  setHouseRows,
                  "sheet_house",
                  makeHouseRow,
                  "sotib olingan uy"
                );
              }}
            >
              <thead>
                <tr>
                  <th className="w-9 text-center">№</th>
                  <th className="min-w-[165px]">Loyiha *</th>
                  <th className="min-w-[155px]">Uy egasi (F.I.Sh) *</th>
                  <th className="min-w-[140px]">Telefon</th>
                  <th className="min-w-[165px]">Manzil *</th>
                  <th className="min-w-[115px]">Kadastr №</th>
                  <th className="min-w-[125px] text-right">Kelishilgan *</th>
                  <th className="min-w-[125px]">Valyuta / Kurs</th>
                  <th className="min-w-[120px] text-right">Jami (UZS)</th>
                  <th className="min-w-[165px] text-right">To&apos;landi (UZS)</th>
                  <th className="min-w-[90px]">Usul</th>
                  <th className="min-w-[125px]">Sana *</th>
                  <th className="min-w-[130px]">Izoh</th>
                  <th className="w-16 text-center">Amal</th>
                </tr>
              </thead>
              <tbody>
                {houseRows.map((row, idx) => {
                  const totUzs = calcUzs(row.agreed_price, row.currency, row.exchange_rate);
                  return (
                    <tr key={idx}>
                      <td className="excel-row-num">{idx + 1}</td>
                      <td>
                        <SearchableSelect
                          ariaLabel={`Loyiha (${idx + 1}-qator)`}
                          value={row.project}
                          onChange={(v) => hpOps.updateRow(idx, { project: v })}
                          options={projectOptions}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Uy egasi (${idx + 1}-qator)`}
                          type="text"
                          placeholder="F.I.Sh *"
                          value={row.owner_name}
                          onChange={(e) => hpOps.updateRow(idx, { owner_name: e.target.value })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <NumericInput
                          aria-label={`Telefon (${idx + 1}-qator)`}
                          mode="phone"
                          placeholder="+998 90..."
                          value={row.owner_phone}
                          onValueChange={(v) => hpOps.updateRow(idx, { owner_phone: v })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Uy manzili (${idx + 1}-qator)`}
                          type="text"
                          placeholder="Hovli manzili *"
                          value={row.house_address}
                          onChange={(e) => hpOps.updateRow(idx, { house_address: e.target.value })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Kadastr (${idx + 1}-qator)`}
                          type="text"
                          value={row.cadastral_number}
                          onChange={(e) => hpOps.updateRow(idx, { cadastral_number: e.target.value })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <NumericInput
                          aria-label={`Kelishilgan narx (${idx + 1}-qator)`}
                          mode="currency"
                          min={0.01}
                          placeholder="0"
                          value={row.agreed_price}
                          onValueChange={(v) => hpOps.updateRow(idx, { agreed_price: v })}
                          className="excel-cell-input text-right"
                        />
                      </td>
                      <td>
                        <div className="flex items-center">
                          <select
                            aria-label={`Valyuta (${idx + 1}-qator)`}
                            value={row.currency}
                            onChange={(e) => hpOps.updateRow(idx, { currency: e.target.value as Currency })}
                            className="excel-cell-input w-[64px] border-r border-[#E2E8F0]"
                          >
                            <option value="UZS">UZS</option>
                            <option value="USD">USD</option>
                          </select>
                          {row.currency === "USD" ? (
                            <NumericInput
                              aria-label={`USD kursi (${idx + 1}-qator)`}
                              mode="rate"
                              min={1}
                              value={row.exchange_rate}
                              onValueChange={(v) => hpOps.updateRow(idx, { exchange_rate: v })}
                              className="excel-cell-input text-right w-[74px]"
                            />
                          ) : (
                            <span className="px-2 text-[11px] text-slate-400">1:1</span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 text-right font-bold tabular-nums bg-[#F8FAFC] whitespace-nowrap">
                        {formatMoney(totUzs)}
                      </td>
                      <td>
                        <div className="flex items-center">
                          <NumericInput
                            aria-label={`To'landi (${idx + 1}-qator)`}
                            mode="currency"
                            min={0}
                            value={row.paid_amount_uzs}
                            onValueChange={(v) => hpOps.updateRow(idx, { paid_amount_uzs: v })}
                            className="excel-cell-input text-right min-w-[95px]"
                          />
                          <button
                            type="button"
                            onClick={() => hpOps.updateRow(idx, { paid_amount_uzs: String(totUzs) })}
                            className="min-h-[26px] px-1.5 text-[10.5px] font-semibold text-[#107C41] hover:bg-emerald-50 border-l border-[#E2E8F0] shrink-0"
                          >
                            To&apos;liq
                          </button>
                          <button
                            type="button"
                            onClick={() => hpOps.updateRow(idx, { paid_amount_uzs: "0" })}
                            className="min-h-[26px] px-1.5 text-[10.5px] text-slate-600 hover:bg-slate-100 border-l border-[#E2E8F0] shrink-0"
                          >
                            0
                          </button>
                        </div>
                      </td>
                      <td>
                        <select
                          aria-label={`To'lov usuli (${idx + 1}-qator)`}
                          value={row.payment_method}
                          onChange={(e) => hpOps.updateRow(idx, { payment_method: e.target.value as PaymentMethod })}
                          className="excel-cell-input"
                        >
                          <option value="CASH">Naqd</option>
                          <option value="BANK_TRANSFER">Shotdan</option>
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={`Sana (${idx + 1}-qator)`}
                          type="date"
                          value={row.date}
                          onChange={(e) => hpOps.updateRow(idx, { date: e.target.value })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Izoh (${idx + 1}-qator)`}
                          type="text"
                          value={row.notes}
                          onChange={(e) => hpOps.updateRow(idx, { notes: e.target.value })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <RowActionButtons
                          rowIndex={idx}
                          canDelete={houseRows.length > 1}
                          onDuplicate={() => hpOps.duplicateRow(idx)}
                          onDelete={() => hpOps.removeRow(idx)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </ExcelSheetFrame>
          );
        }

        if (housingSub === "house_payment") {
          return (
            <ExcelSheetFrame
              title="Sotib olingan uyga bo'lib to'lash (Excel kiritish)"
              subHeader={subHeader}
              rowCount={housePayRows.length}
              readyCount={readyHousePay}
              saving={saving}
              error={error}
              onAddRow={hppOps.addRows}
              onClear={hppOps.clear}
              onBackToList={() => goToList()}
              onSubmit={(e) => {
                e.preventDefault();
                submitBatch(
                  housePayRows,
                  (r) => Boolean(r.house_purchase || r.amount || r.notes),
                  (r, n) => {
                    if (!r.house_purchase) return `${n}-qator: Uyni tanlang.`;
                    if (!(Number(r.amount) > 0)) return `${n}-qator: To'lov summasini kiriting.`;
                    return null;
                  },
                  async (r) => {
                    await apiClient.post("/finance/house-purchase-payments/", {
                      house_purchase: Number(r.house_purchase),
                      amount: r.amount,
                      currency: r.currency,
                      exchange_rate: r.currency === "USD" ? r.exchange_rate : "1.00",
                      payment_method: r.payment_method,
                      date: r.date,
                      notes: r.notes,
                    });
                  },
                  setHousePayRows,
                  "sheet_house_pay",
                  makeHousePayRow,
                  "uy to'lovi"
                );
              }}
            >
              <thead>
                <tr>
                  <th className="w-9 text-center">№</th>
                  <th className="min-w-[260px]">Sotib olingan uy *</th>
                  <th className="min-w-[120px] text-right">Qoldiq qarz</th>
                  <th className="min-w-[165px] text-right">To&apos;lov summasi *</th>
                  <th className="min-w-[130px]">Valyuta / Kurs</th>
                  <th className="min-w-[125px] text-right">Jami (UZS)</th>
                  <th className="min-w-[95px]">Usul *</th>
                  <th className="min-w-[125px]">Sana *</th>
                  <th className="min-w-[150px]">Izoh</th>
                  <th className="w-16 text-center">Amal</th>
                </tr>
              </thead>
              <tbody>
                {housePayRows.map((row, idx) => {
                  const found = houseList.find((h) => String(h.id) === row.house_purchase);
                  const uzs = calcUzs(row.amount, row.currency, row.exchange_rate);
                  return (
                    <tr key={idx}>
                      <td className="excel-row-num">{idx + 1}</td>
                      <td>
                        <SearchableSelect
                          ariaLabel={`Sotib olingan uy (${idx + 1}-qator)`}
                          value={row.house_purchase}
                          onChange={(v) => hppOps.updateRow(idx, { house_purchase: v })}
                          options={houseOptions}
                          placeholder="Uyni tanlang..."
                          searchPlaceholder="Egasi yoki manzil..."
                        />
                      </td>
                      <td className="px-2 text-right font-bold tabular-nums text-[#B91C1C] bg-[#F8FAFC] whitespace-nowrap">
                        {found ? formatMoney(found.debt_uzs) : "0"}
                      </td>
                      <td>
                        <div className="flex items-center">
                          <NumericInput
                            aria-label={`To'lov summasi (${idx + 1}-qator)`}
                            mode="currency"
                            min={0.01}
                            placeholder="0"
                            value={row.amount}
                            onValueChange={(v) => hppOps.updateRow(idx, { amount: v })}
                            className="excel-cell-input text-right min-w-[95px]"
                          />
                          {found && Number(found.debt_uzs) > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                hppOps.updateRow(idx, { currency: "UZS", amount: String(Number(found.debt_uzs)) })
                              }
                              className="min-h-[26px] px-1.5 text-[10.5px] font-semibold text-[#107C41] hover:bg-emerald-50 border-l border-[#E2E8F0] shrink-0"
                            >
                              Qoldiq
                            </button>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="flex items-center">
                          <select
                            aria-label={`Valyuta (${idx + 1}-qator)`}
                            value={row.currency}
                            onChange={(e) => hppOps.updateRow(idx, { currency: e.target.value as Currency })}
                            className="excel-cell-input w-[64px] border-r border-[#E2E8F0]"
                          >
                            <option value="UZS">UZS</option>
                            <option value="USD">USD</option>
                          </select>
                          {row.currency === "USD" ? (
                            <NumericInput
                              aria-label={`USD kursi (${idx + 1}-qator)`}
                              mode="rate"
                              min={1}
                              value={row.exchange_rate}
                              onValueChange={(v) => hppOps.updateRow(idx, { exchange_rate: v })}
                              className="excel-cell-input text-right w-[74px]"
                            />
                          ) : (
                            <span className="px-2 text-[11px] text-slate-400">1:1</span>
                          )}
                        </div>
                      </td>
                      <td className="px-2 text-right font-bold tabular-nums text-[#15803D] bg-[#F8FAFC] whitespace-nowrap">
                        {formatMoney(uzs)}
                      </td>
                      <td>
                        <select
                          aria-label={`To'lov usuli (${idx + 1}-qator)`}
                          value={row.payment_method}
                          onChange={(e) => hppOps.updateRow(idx, { payment_method: e.target.value as PaymentMethod })}
                          className="excel-cell-input"
                        >
                          <option value="CASH">Naqd</option>
                          <option value="BANK_TRANSFER">Shotdan</option>
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={`Sana (${idx + 1}-qator)`}
                          type="date"
                          value={row.date}
                          onChange={(e) => hppOps.updateRow(idx, { date: e.target.value })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Izoh (${idx + 1}-qator)`}
                          type="text"
                          value={row.notes}
                          onChange={(e) => hppOps.updateRow(idx, { notes: e.target.value })}
                          className="excel-cell-input"
                        />
                      </td>
                      <td>
                        <RowActionButtons
                          rowIndex={idx}
                          canDelete={housePayRows.length > 1}
                          onDuplicate={() => hppOps.duplicateRow(idx)}
                          onDelete={() => hppOps.removeRow(idx)}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </ExcelSheetFrame>
          );
        }

        return (
          <ExcelSheetFrame
            title="Odamlarga berilgan kvartira puli / Ijara (Excel kiritish)"
            subHeader={subHeader}
            rowCount={allowanceRows.length}
            readyCount={readyAllowance}
            saving={saving}
            error={error}
            onAddRow={aaOps.addRows}
            onClear={aaOps.clear}
            onBackToList={() => goToList()}
            onSubmit={(e) => {
              e.preventDefault();
              submitBatch(
                allowanceRows,
                (r) => Boolean(r.recipient_name || r.house_purchase || r.amount || r.notes),
                (r, n) => {
                  if (!r.project) return `${n}-qator: Loyihani tanlang.`;
                  if (!r.recipient_name.trim() && !r.house_purchase) return `${n}-qator: Oluvchini kiriting.`;
                  if (!(Number(r.amount) > 0)) return `${n}-qator: Summani kiriting.`;
                  return null;
                },
                async (r) => {
                  await apiClient.post("/finance/apartment-allowances/", {
                    project: Number(r.project),
                    house_purchase: r.house_purchase ? Number(r.house_purchase) : null,
                    recipient_name: r.recipient_name,
                    recipient_phone: r.recipient_phone,
                    period_month: r.period_month,
                    amount: r.amount,
                    currency: r.currency,
                    exchange_rate: r.currency === "USD" ? r.exchange_rate : "1.00",
                    payment_method: r.payment_method,
                    date: r.date,
                    notes: r.notes,
                  });
                },
                setAllowanceRows,
                "sheet_allowance",
                makeAllowanceRow,
                "kvartira puli"
              );
            }}
          >
            <thead>
              <tr>
                <th className="w-9 text-center">№</th>
                <th className="min-w-[165px]">Loyiha *</th>
                <th className="min-w-[195px]">Bog&apos;langan uy (ixtiyoriy)</th>
                <th className="min-w-[155px]">Oluvchi (F.I.Sh) *</th>
                <th className="min-w-[135px]">Telefon</th>
                <th className="min-w-[115px]">Oy</th>
                <th className="min-w-[125px] text-right">Summa *</th>
                <th className="min-w-[125px]">Valyuta / Kurs</th>
                <th className="min-w-[120px] text-right">Jami (UZS)</th>
                <th className="min-w-[90px]">Usul</th>
                <th className="min-w-[125px]">Sana *</th>
                <th className="min-w-[130px]">Izoh</th>
                <th className="w-16 text-center">Amal</th>
              </tr>
            </thead>
            <tbody>
              {allowanceRows.map((row, idx) => {
                const projHouseOpts = (
                  row.project ? houseList.filter((h) => String(h.project) === row.project) : houseList
                ).map((h) => ({
                  value: String(h.id),
                  label: `${h.owner_name} — ${h.house_address}`,
                  keywords: h.owner_phone,
                }));
                const uzs = calcUzs(row.amount, row.currency, row.exchange_rate);
                return (
                  <tr key={idx}>
                    <td className="excel-row-num">{idx + 1}</td>
                    <td>
                      <SearchableSelect
                        ariaLabel={`Loyiha (${idx + 1}-qator)`}
                        value={row.project}
                        onChange={(v) => aaOps.updateRow(idx, { project: v, house_purchase: "" })}
                        options={projectOptions}
                      />
                    </td>
                    <td>
                      <SearchableSelect
                        ariaLabel={`Bog'langan uy (${idx + 1}-qator)`}
                        value={row.house_purchase}
                        emptyLabel="Alohida kishi"
                        options={projHouseOpts}
                        onChange={(val) => {
                          const found = houseList.find((h) => String(h.id) === val);
                          aaOps.updateRow(idx, {
                            house_purchase: val,
                            ...(found
                              ? {
                                  project: String(found.project),
                                  recipient_name: found.owner_name,
                                  recipient_phone: found.owner_phone,
                                }
                              : {}),
                          });
                        }}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Oluvchi F.I.Sh (${idx + 1}-qator)`}
                        type="text"
                        placeholder="F.I.Sh *"
                        value={row.recipient_name}
                        onChange={(e) => aaOps.updateRow(idx, { recipient_name: e.target.value })}
                        className="excel-cell-input"
                      />
                    </td>
                    <td>
                      <NumericInput
                        aria-label={`Telefon (${idx + 1}-qator)`}
                        mode="phone"
                        placeholder="+998 90..."
                        value={row.recipient_phone}
                        onValueChange={(v) => aaOps.updateRow(idx, { recipient_phone: v })}
                        className="excel-cell-input"
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Qaysi oy (${idx + 1}-qator)`}
                        type="month"
                        value={row.period_month}
                        onChange={(e) => aaOps.updateRow(idx, { period_month: e.target.value })}
                        className="excel-cell-input"
                      />
                    </td>
                    <td>
                      <NumericInput
                        aria-label={`Summa (${idx + 1}-qator)`}
                        mode="currency"
                        min={0.01}
                        placeholder="0"
                        value={row.amount}
                        onValueChange={(v) => aaOps.updateRow(idx, { amount: v })}
                        className="excel-cell-input text-right"
                      />
                    </td>
                    <td>
                      <div className="flex items-center">
                        <select
                          aria-label={`Valyuta (${idx + 1}-qator)`}
                          value={row.currency}
                          onChange={(e) => aaOps.updateRow(idx, { currency: e.target.value as Currency })}
                          className="excel-cell-input w-[64px] border-r border-[#E2E8F0]"
                        >
                          <option value="UZS">UZS</option>
                          <option value="USD">USD</option>
                        </select>
                        {row.currency === "USD" ? (
                          <NumericInput
                            aria-label={`USD kursi (${idx + 1}-qator)`}
                            mode="rate"
                            min={1}
                            value={row.exchange_rate}
                            onValueChange={(v) => aaOps.updateRow(idx, { exchange_rate: v })}
                            className="excel-cell-input text-right w-[74px]"
                          />
                        ) : (
                          <span className="px-2 text-[11px] text-slate-400">1:1</span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 text-right font-bold tabular-nums text-[#B91C1C] bg-[#F8FAFC] whitespace-nowrap">
                      {formatMoney(uzs)}
                    </td>
                    <td>
                      <select
                        aria-label={`To'lov usuli (${idx + 1}-qator)`}
                        value={row.payment_method}
                        onChange={(e) => aaOps.updateRow(idx, { payment_method: e.target.value as PaymentMethod })}
                        className="excel-cell-input"
                      >
                        <option value="CASH">Naqd</option>
                        <option value="BANK_TRANSFER">Shotdan</option>
                      </select>
                    </td>
                    <td>
                      <input
                        aria-label={`Sana (${idx + 1}-qator)`}
                        type="date"
                        value={row.date}
                        onChange={(e) => aaOps.updateRow(idx, { date: e.target.value })}
                        className="excel-cell-input"
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Izoh (${idx + 1}-qator)`}
                        type="text"
                        value={row.notes}
                        onChange={(e) => aaOps.updateRow(idx, { notes: e.target.value })}
                        className="excel-cell-input"
                      />
                    </td>
                    <td>
                      <RowActionButtons
                        rowIndex={idx}
                        canDelete={allowanceRows.length > 1}
                        onDuplicate={() => aaOps.duplicateRow(idx)}
                        onDelete={() => aaOps.removeRow(idx)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ExcelSheetFrame>
        );
      })()}

      {/* 7. PUL YIG'IMI (TUSHUM) */}
      {viewMode === "form" && openedDocId === null && tab === "revenue" && (
        <ExcelSheetFrame
          title="Pul yig'imi / Kvartira sotish va investitsiya (1C Hujjat + Excel jadval)"
          rowCount={revenueRows.length}
          readyCount={readyRevenue}
          saving={saving}
          error={error}
          onAddRow={revOps.addRows}
          onClear={revOps.clear}
          onBackToList={() => goToList()}
          onSubmit={(e) => {
            e.preventDefault();
            submitAtomicDoc({
              endpoint: "/finance/revenues/batch/",
              rows: revenueRows,
              isTouched: (r) => Boolean(r.payer_name || r.amount || r.apartment_info),
              validate: (activeRows) => {
                if (!revenueDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
                if (!revenueDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
                for (let i = 0; i < activeRows.length; i++) {
                  const r = activeRows[i];
                  if (!r.payer_name.trim()) return `${i + 1}-qator: To'lovchi nomini kiriting.`;
                  if (!(Number(r.amount) > 0)) return `${i + 1}-qator: Summa 0 dan katta bo'lishi kerak.`;
                }
                return null;
              },
              buildPayload: (activeRows) => ({
                project: Number(revenueDoc.project),
                date: revenueDoc.date,
                currency: revenueDoc.currency,
                exchange_rate: revenueDoc.currency === "USD" ? revenueDoc.exchange_rate : "1.00",
                payment_method: revenueDoc.payment_method,
                notes: revenueDoc.notes,
                items: activeRows.map((r) => ({
                  source_type: r.source_type,
                  payer_name: r.payer_name,
                  apartment_info: r.apartment_info,
                  amount: r.amount,
                })),
              }),
              clearFn: revOps.clear,
              successNoun: "pul yig'imi qatori",
            });
          }}
          docHeader={
            <OneCHeaderStrip
              idPrefix="rev-doc"
              projectOptions={projectOptions}
              project={revenueDoc.project}
              onProject={(v) => revOps.updateHeader({ project: v })}
              date={revenueDoc.date}
              onDate={(v) => revOps.updateHeader({ date: v })}
              currency={revenueDoc.currency}
              exchangeRate={revenueDoc.exchange_rate}
              onCurrency={(v) => revOps.updateHeader({ currency: v })}
              onExchangeRate={(v) => revOps.updateHeader({ exchange_rate: v })}
              paymentMethod={revenueDoc.payment_method}
              onPaymentMethod={(v) => revOps.updateHeader({ payment_method: v })}
              cashFirst
              notes={revenueDoc.notes}
              onNotes={(v) => revOps.updateHeader({ notes: v })}
            />
          }
        >
          <thead>
            <tr>
              <th className="w-9 text-center">№</th>
              <th className="min-w-[165px]">Manba *</th>
              <th className="min-w-[190px]">To&apos;lovchi *</th>
              <th className="min-w-[175px]">Kvartira / Shartnoma</th>
              <th className="min-w-[135px] text-right">Summa ({revenueDoc.currency}) *</th>
              <th className="min-w-[140px] text-right">Jami (UZS)</th>
              <th className="w-16 text-center">Amal</th>
            </tr>
          </thead>
          <tbody>
            {revenueRows.map((row, idx) => {
              const uzs = calcUzs(row.amount, revenueDoc.currency, revenueDoc.exchange_rate);
              return (
                <tr key={idx}>
                  <td className="excel-row-num">{idx + 1}</td>
                  <td>
                    <select
                      aria-label={`Tushum manbai (${idx + 1}-qator)`}
                      value={row.source_type}
                      onChange={(e) => revOps.updateRow(idx, { source_type: e.target.value })}
                      className="excel-cell-input"
                    >
                      <option value="APARTMENT_SALE">Kvartira sotish</option>
                      <option value="INVESTOR">Investor ulushi</option>
                      <option value="LOAN">Qarz / Kredit</option>
                      <option value="OTHER">Boshqa tushum</option>
                    </select>
                  </td>
                  <td>
                    <input
                      aria-label={`To'lovchi (${idx + 1}-qator)`}
                      type="text"
                      placeholder="F.I.Sh / Investor *"
                      value={row.payer_name}
                      onChange={(e) => revOps.updateRow(idx, { payer_name: e.target.value })}
                      className="excel-cell-input"
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Kvartira / Shartnoma (${idx + 1}-qator)`}
                      type="text"
                      placeholder="B-blok, 7-qavat, 38-kv"
                      value={row.apartment_info}
                      onChange={(e) => revOps.updateRow(idx, { apartment_info: e.target.value })}
                      className="excel-cell-input"
                    />
                  </td>
                  <td>
                    <NumericInput
                      aria-label={`Summa (${idx + 1}-qator)`}
                      mode="currency"
                      min={0.01}
                      placeholder="0"
                      value={row.amount}
                      onValueChange={(v) => revOps.updateRow(idx, { amount: v })}
                      className="excel-cell-input text-right"
                    />
                  </td>
                  <td className="px-2 text-right font-bold tabular-nums text-[#15803D] bg-[#F8FAFC] whitespace-nowrap">
                    {formatMoney(uzs)}
                  </td>
                  <td>
                    <RowActionButtons
                      rowIndex={idx}
                      canDelete={revenueRows.length > 1}
                      onDuplicate={() => revOps.duplicateRow(idx)}
                      onDelete={() => revOps.removeRow(idx)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5}>HUJJAT JAMI:</td>
              <td className="num-cell text-[#15803D]">{formatMoney(revTotalSum)}</td>
              <td />
            </tr>
          </tfoot>
        </ExcelSheetFrame>
      )}
    </div>
  );
}
