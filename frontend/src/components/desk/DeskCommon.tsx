import { useId, type ReactNode } from "react";
import { NumericInput } from "../NumericInput";
import { CatalogSelect } from "../CatalogSelect";
import { type SelectOption } from "../SearchableSelect";
import { loadDraft } from "../../utils/drafts";
import { formatQty, shiftDateISO, todayISO } from "../../utils/format";
import { convertInputQtyToBase, getAvailableInputUnits } from "../../utils/materialCalc";
import type { Currency, Material, PaymentMethod } from "../../types";

export const DEFAULT_RATE = "12850";

export interface BaseDocHeader {
  project: string;
  date: string;
  notes: string;
}

export interface CurrencyDocHeader extends BaseDocHeader {
  currency: Currency;
  exchange_rate: string;
  payment_method: PaymentMethod;
}

export interface IncomeDocHeader extends CurrencyDocHeader {
  paid_amount_uzs: string;
}

export interface TransferDocHeader {
  from_project: string;
  to_project: string;
  date: string;
  notes: string;
}

export interface PayrollDocHeader extends BaseDocHeader {
  payment_method: PaymentMethod;
}

export interface IncomeRow {
  material: string;
  supplier: string;
  input_unit: string;
  quantity: string;
  secondary_quantity: string;
  size_spec: string;
  unit_price: string;
  invoice_number: string;
}

export interface ExpenseRow {
  material: string;
  input_unit: string;
  quantity: string;
  secondary_quantity: string;
  block_or_floor: string;
}

export interface TransferRow {
  material: string;
  input_unit: string;
  quantity: string;
  secondary_quantity: string;
}

export interface PaymentRow {
  supplier: string;
  category: string;
  amount: string;
}

export interface PayrollRow {
  brigade: string;
  worker_or_brigade_name: string;
  work_description: string;
  accrued_amount_uzs: string;
  paid_amount_uzs: string;
}

export interface ExtraExpenseRow {
  expense_category: string;
  title: string;
  amount: string;
}

export interface HousePurchaseRow {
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

export interface HousePaymentRow {
  house_purchase: string;
  amount: string;
  currency: Currency;
  exchange_rate: string;
  payment_method: PaymentMethod;
  date: string;
  notes: string;
}

export interface AllowanceRow {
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

export interface RevenueRow {
  source_type: string;
  payer_name: string;
  apartment_info: string;
  amount: string;
}

export interface DocOps<H extends object, R extends object> {
  updateHeader: (patch: Partial<H>) => void;
  updateRow: (idx: number, patch: Partial<R>) => void;
  addRows: (count?: number) => void;
  duplicateRow: (idx: number) => void;
  removeRow: (idx: number) => void;
  clear: () => void;
}

export interface SheetOps<T extends object> {
  updateRow: (idx: number, patch: Partial<T>) => void;
  addRows: (count?: number) => void;
  duplicateRow: (idx: number) => void;
  removeRow: (idx: number) => void;
  clear: () => void;
}

export type SubmitAtomicDocFn = <H extends object, R extends object>(cfg: {
  endpoint: string;
  rows: R[];
  isTouched: (r: R) => boolean;
  validate: (activeRows: R[]) => string | null;
  buildPayload: (activeRows: R[]) => Record<string, unknown>;
  clearFn: () => void;
  successNoun: string;
  _headerType?: H;
}) => Promise<void>;

export type SubmitBatchFn = <T>(
  rows: T[],
  isTouched: (r: T) => boolean,
  validateRow: (r: T, rowNum: number) => string | null,
  postRow: (r: T, editId?: number | null) => Promise<void>,
  setter: React.Dispatch<React.SetStateAction<T[]>>,
  draftKey: string,
  makeBlank: () => T,
  successNoun: string
) => Promise<void>;

export function loadDocDraft<H extends object, R extends object>(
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

export function loadRowsDraft<T>(key: string, makeDefault: () => T): { rows: T[]; restored: boolean } {
  const { value, restored } = loadDraft<{ rows?: T[] }>(key, {});
  if (Array.isArray(value.rows) && value.rows.length > 0) {
    return { rows: value.rows.map((r) => ({ ...makeDefault(), ...r })), restored };
  }
  return { rows: [makeDefault()], restored: false };
}

export function calcSecondary(qty: string, mat?: Material): string {
  const q = Number(qty || 0);
  const factor = Number(mat?.secondary_per_unit || 0);
  if (!mat?.secondary_unit || !(factor > 0) || !(q > 0)) return "";
  return String(Math.round(q * factor * 100) / 100);
}

export function calcPrimary(secQty: string, mat?: Material): string {
  const s = Number(secQty || 0);
  const factor = Number(mat?.secondary_per_unit || 0);
  if (!mat?.secondary_unit || !(factor > 0) || !(s > 0)) return "";
  return String(Math.round((s / factor) * 100) / 100);
}

export function UnitQtyCell({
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
}) {
  const uid = useId();
  const opts = getAvailableInputUnits(mat);
  const activeUnit = inputUnit && opts.some((o) => o.unit === inputUnit) ? inputUnit : mat?.unit ?? "";
  return (
    <div className="flex items-center">
      <NumericInput
        id={`qty-${uid}`}
        name={`qty_${uid}`}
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
          id={`unit-${uid}`}
          name={`unit_${uid}`}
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
}

export function SecondaryOrPreviewCell({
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
}) {
  const uid = useId();
  const opts = getAvailableInputUnits(mat);
  const activeUnit = inputUnit && opts.some((o) => o.unit === inputUnit) ? inputUnit : mat?.unit ?? "";
  if (onSizeSpecChange && mat?.category_code === "PLITA") {
    const qtyNum = Number(quantity || 0);
    const stdLen = Number(mat.standard_length_m || 0);
    const conv = activeUnit && activeUnit !== mat.unit ? convertInputQtyToBase(mat, activeUnit, qtyNum) : null;
    const directMeters = activeUnit === mat.unit && stdLen > 0 && qtyNum > 0 ? qtyNum * stdLen : 0;
    return (
      <div className="space-y-0.5">
        <input
          id={`spec-${uid}`}
          name={`size_spec_${idx}`}
          aria-label={`Plita razmeri (${idx + 1}-qator)`}
          type="text"
          placeholder="600x120"
          value={sizeSpec ?? ""}
          onChange={(e) => onSizeSpecChange(e.target.value)}
          className="excel-cell-input"
        />
        {conv && conv.baseQty > 0 && (
          <div className="text-[10.5px] font-semibold text-[#107C41] tabular-nums text-right px-1">
            = {formatQty(conv.baseQty)} {mat.unit}
            {conv.secondaryQty && mat.secondary_unit && mat.secondary_unit !== activeUnit
              ? ` (${formatQty(conv.secondaryQty)} ${mat.secondary_unit})`
              : ""}
          </div>
        )}
        {directMeters > 0 && (
          <div className="text-[10.5px] font-semibold text-[#107C41] tabular-nums text-right px-1">
            = {formatQty(directMeters)} m
          </div>
        )}
      </div>
    );
  }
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
          id={`sec-${uid}`}
          name={`sec_qty_${idx}`}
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
}

export function OneCHeaderStrip({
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
  extraControls?: ReactNode;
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
        <CatalogSelect
          kind="project"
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
                id={`${idPrefix}-rate`}
                name="exchange_rate"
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
            aria-label="To'lov usuli"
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

export const DESK_ENDPOINT_MAP: Record<string, string> = {
  income: "/warehouse/incomes/",
  expense: "/warehouse/expenses/",
  transfer: "/warehouse/transfers/",
  payment: "/finance/supplier-payments/",
  "payroll:payroll": "/finance/payroll/",
  "payroll:extra": "/finance/expenses/",
  "housing:house_purchase": "/finance/house-purchases/",
  "housing:house_payment": "/finance/house-purchase-payments/",
  "housing:allowance": "/finance/apartment-allowances/",
  revenue: "/finance/revenues/",
};
