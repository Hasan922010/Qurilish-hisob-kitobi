import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { apiClient, extractErrorMessage } from "../../api/client";
import { NumericInput } from "../NumericInput";
import { SearchableSelect, type SelectOption } from "../SearchableSelect";
import { formatMoney, formatQty } from "../../utils/format";
import { convertBetweenInputUnits } from "../../utils/materialCalc";
import { calcUzs, ExcelSheetFrame, RowActionButtons } from "./ExcelSheetFrame";
import {
  calcPrimary,
  calcSecondary,
  OneCHeaderStrip,
  SecondaryOrPreviewCell,
  UnitQtyCell,
  type BaseDocHeader,
  type DocOps,
  type ExpenseRow,
  type IncomeDocHeader,
  type IncomeRow,
  type SubmitAtomicDocFn,
  type TransferDocHeader,
  type TransferRow,
} from "./DeskCommon";
import type { Material, MaterialCategory, ProjectStock } from "../../types";

interface DeskWarehouseSheetsProps {
  tab: "income" | "expense" | "transfer";
  saving: boolean;
  error: string;
  matList: Material[];
  categories: MaterialCategory[];
  categoryFilter?: string;
  onMaterialCreated: (material: Material) => void;
  projectOptions: SelectOption[];
  materialOptions: SelectOption[];
  supplierOptions: SelectOption[];
  currentStockLookup: (projectIdStr: string, materialIdStr: string) => ProjectStock | undefined;
  submitAtomicDoc: SubmitAtomicDocFn;
  goToList: () => void;
  incomeDoc: IncomeDocHeader;
  incomeRows: IncomeRow[];
  incOps: DocOps<IncomeDocHeader, IncomeRow>;
  readyIncome: number;
  incTotalSum: number;
  incPaidSum: number;
  expenseDoc: BaseDocHeader;
  expenseRows: ExpenseRow[];
  expOps: DocOps<BaseDocHeader, ExpenseRow>;
  readyExpense: number;
  transferDoc: TransferDocHeader;
  transferRows: TransferRow[];
  trOps: DocOps<TransferDocHeader, TransferRow>;
  readyTransfer: number;
}

export function DeskWarehouseSheets({
  tab,
  saving,
  error,
  matList,
  categories,
  categoryFilter = "",
  onMaterialCreated,
  projectOptions,
  materialOptions,
  supplierOptions,
  currentStockLookup,
  submitAtomicDoc,
  goToList,
  incomeDoc,
  incomeRows,
  incOps,
  readyIncome,
  incTotalSum,
  incPaidSum,
  expenseDoc,
  expenseRows,
  expOps,
  readyExpense,
  transferDoc,
  transferRows,
  trOps,
  readyTransfer,
}: DeskWarehouseSheetsProps) {
  const [matModalRowIdx, setMatModalRowIdx] = useState<number | null>(null);
  const [matSaving, setMatSaving] = useState(false);
  const [matErr, setMatErr] = useState("");
  const [newMat, setNewMat] = useState({
    category: "",
    name: "",
    unit: "dona",
    secondary_unit: "",
    secondary_per_unit: "",
    standard_length_m: "",
  });

  const openQuickMatModal = (rowIdx: number, initialName = "") => {
    const matchedCat =
      (categoryFilter && categories.find((c) => c.code.toUpperCase() === categoryFilter.toUpperCase())) ||
      categories[0];
    setMatErr("");
    setNewMat({
      category: matchedCat ? String(matchedCat.id) : "",
      name: initialName,
      unit: matchedCat?.unit_label || "dona",
      secondary_unit: matchedCat?.secondary_unit_label || "",
      secondary_per_unit: "",
      standard_length_m: "",
    });
    setMatModalRowIdx(rowIdx);
  };

  useEffect(() => {
    if (matModalRowIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMatModalRowIdx(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [matModalRowIdx]);

  const handleQuickCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (matModalRowIdx === null) return;
    setMatErr("");
    if (!newMat.category) {
      setMatErr("Kategoriyani tanlang.");
      return;
    }
    if (!newMat.name.trim()) {
      setMatErr("Mahsulot nomini kiriting.");
      return;
    }
    if (!newMat.unit.trim()) {
      setMatErr("Asosiy o'lchov birligini kiriting.");
      return;
    }
    setMatSaving(true);
    try {
      const payload = {
        category: Number(newMat.category),
        name: newMat.name.trim(),
        unit: newMat.unit.trim(),
        secondary_unit: newMat.secondary_unit.trim(),
        secondary_per_unit:
          newMat.secondary_unit.trim() && newMat.secondary_per_unit ? newMat.secondary_per_unit : "0.000000",
        standard_length_m: newMat.standard_length_m ? newMat.standard_length_m : "0.000",
      };
      const res = await apiClient.post<Material>("/warehouse/materials/", payload);
      const created = res.data;
      onMaterialCreated(created);
      const currentQty = incomeRows[matModalRowIdx]?.quantity ?? "";
      incOps.updateRow(matModalRowIdx, {
        material: String(created.id),
        input_unit: created.unit,
        secondary_quantity: calcSecondary(currentQty, created),
        size_spec: "",
      });
      setMatModalRowIdx(null);
    } catch (err) {
      setMatErr(extractErrorMessage(err));
    } finally {
      setMatSaving(false);
    }
  };

  if (tab === "income") {
    return (
      <>
      <ExcelSheetFrame
        title="Mahsulot kirimi (1C Hujjat + Excel jadval)"
        rowCount={incomeRows.length}
        readyCount={readyIncome}
        saving={saving}
        error={error}
        onAddRow={incOps.addRows}
        onClear={incOps.clear}
        onBackToList={goToList}
        onSubmit={(e) => {
          e.preventDefault();
          submitAtomicDoc({
            endpoint: "/warehouse/incomes/batch/",
            rows: incomeRows,
            isTouched: (r) => Boolean(r.material || r.supplier || r.quantity || r.unit_price || r.invoice_number),
            validate: (activeRows) => {
              if (!incomeDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
              if (!incomeDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
              if (incomeDoc.currency === "USD" && !(Number(incomeDoc.exchange_rate) > 0)) {
                return "Hujjat sarlavhasi: USD kursini kiriting.";
              }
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
              if (paid > Math.round(tot * 100) / 100) {
                return "To'langan summa hujjat jami summasidan katta bo'lishi mumkin emas.";
              }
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
            <th className="min-w-[215px]">
              <div className="flex items-center justify-between gap-1.5">
                <span>Material *</span>
                <button
                  type="button"
                  onClick={() => openQuickMatModal(0, "")}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-[#107C41] text-[10.5px] font-semibold hover:bg-emerald-100"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  <span>Yangi</span>
                </button>
              </div>
            </th>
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
                    onCreateNew={(q) => openQuickMatModal(idx, q)}
                    createNewLabel="Yangi mahsulot qo'shish"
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
                  <UnitQtyCell
                    mat={mat}
                    value={row.quantity}
                    inputUnit={row.input_unit}
                    ariaLabel={`Miqdor (${idx + 1}-qator)`}
                    unitAriaLabel={`Kirim birligi (${idx + 1}-qator)`}
                    onQtyChange={(v) => {
                      const isBase = !row.input_unit || row.input_unit === mat?.unit;
                      const autoSec = isBase ? calcSecondary(v, mat) : row.secondary_quantity;
                      incOps.updateRow(idx, {
                        quantity: v,
                        ...(isBase && (autoSec || (mat && Number(mat.secondary_per_unit) > 0))
                          ? { secondary_quantity: autoSec }
                          : {}),
                      });
                    }}
                    onUnitChange={(nextUnit) => {
                      const conv = convertBetweenInputUnits(
                        mat,
                        row.input_unit || mat?.unit || "",
                        nextUnit,
                        row.quantity,
                        row.unit_price
                      );
                      incOps.updateRow(idx, {
                        input_unit: nextUnit,
                        quantity: conv.quantity,
                        unit_price: conv.unitPrice,
                        secondary_quantity: nextUnit === mat?.unit ? calcSecondary(conv.quantity, mat) : "",
                      });
                    }}
                  />
                </td>
                <td>
                  <SecondaryOrPreviewCell
                    mat={mat}
                    quantity={row.quantity}
                    secondaryQuantity={row.secondary_quantity}
                    inputUnit={row.input_unit}
                    sizeSpec={row.size_spec}
                    idx={idx}
                    onSecondaryChange={(v) => {
                      const autoPrimary = calcPrimary(v, mat);
                      incOps.updateRow(idx, {
                        secondary_quantity: v,
                        ...(autoPrimary ? { quantity: autoPrimary } : {}),
                      });
                    }}
                    onSizeSpecChange={(v) => incOps.updateRow(idx, { size_spec: v })}
                  />
                </td>
                <td>
                  <div className="flex items-center">
                    <NumericInput
                      id={`inc-price-${idx}`}
                      name={`income_unit_price_${idx}`}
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
                    id={`inc-inv-${idx}`}
                    name={`income_invoice_${idx}`}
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
            <td colSpan={2} className="text-[11px] font-semibold">
              <span className="text-[#15803D]">To&apos;landi: {formatMoney(incPaidSum)}</span> ·{" "}
              <span className="text-[#B91C1C]">Qarz: {formatMoney(Math.max(0, incTotalSum - incPaidSum))}</span>
            </td>
          </tr>
        </tfoot>
      </ExcelSheetFrame>

      {matModalRowIdx !== null && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMatModalRowIdx(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-mat-title"
            className="surface-card w-full max-w-md bg-white shadow-xl overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-[#107C41] text-white flex items-center justify-between gap-2">
              <h2 id="quick-mat-title" className="text-[14px] font-bold">
                Yangi mahsulot qo&apos;shish ({matModalRowIdx + 1}-qatorga)
              </h2>
              <button
                type="button"
                aria-label="Oynani yopish"
                onClick={() => setMatModalRowIdx(null)}
                className="p-1 rounded hover:bg-white/15"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleQuickCreateMaterial} className="p-4 space-y-3">
              {matErr && (
                <div role="alert" className="px-3 py-2 rounded bg-red-50 border border-red-200 text-red-700 text-[12px]">
                  {matErr}
                </div>
              )}
              <div>
                <label htmlFor="qm-cat" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Kategoriya *
                </label>
                <select
                  id="qm-cat"
                  value={newMat.category}
                  onChange={(e) => {
                    const cat = categories.find((c) => String(c.id) === e.target.value);
                    setNewMat((p) => ({
                      ...p,
                      category: e.target.value,
                      unit: cat?.unit_label || p.unit,
                      secondary_unit: cat?.secondary_unit_label || "",
                    }));
                  }}
                  className="excel-input w-full text-[13px]"
                >
                  <option value="">Tanlang...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.unit_label})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label htmlFor="qm-name" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Mahsulot nomi *
                  </label>
                  <input
                    id="qm-name"
                    type="text"
                    autoFocus
                    placeholder="Masalan: Sement M400"
                    value={newMat.name}
                    onChange={(e) => setNewMat((p) => ({ ...p, name: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor="qm-unit" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Birlik *
                  </label>
                  <input
                    id="qm-unit"
                    type="text"
                    placeholder="dona / tonna / m3"
                    value={newMat.unit}
                    onChange={(e) => setNewMat((p) => ({ ...p, unit: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor="qm-sec-unit" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Qo&apos;sh. birlik
                  </label>
                  <input
                    id="qm-sec-unit"
                    type="text"
                    placeholder="qop / metr / m3"
                    value={newMat.secondary_unit}
                    onChange={(e) => setNewMat((p) => ({ ...p, secondary_unit: e.target.value }))}
                    className="excel-input w-full text-[12px]"
                  />
                </div>
                <div>
                  <label htmlFor="qm-sec-rate" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    1 {newMat.unit || "birlik"} = ? {newMat.secondary_unit || "qo'sh"}
                  </label>
                  <NumericInput
                    id="qm-sec-rate"
                    mode="factor"
                    min={0}
                    placeholder="0"
                    value={newMat.secondary_per_unit}
                    onValueChange={(v) => setNewMat((p) => ({ ...p, secondary_per_unit: v }))}
                    className="excel-input w-full text-[12px] text-right"
                  />
                </div>
                <div>
                  <label htmlFor="qm-std-len" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    1 dona uzunlik (m)
                  </label>
                  <NumericInput
                    id="qm-std-len"
                    mode="quantity"
                    min={0}
                    placeholder="12"
                    value={newMat.standard_length_m}
                    onValueChange={(v) => setNewMat((p) => ({ ...p, standard_length_m: v }))}
                    className="excel-input w-full text-[12px] text-right"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setMatModalRowIdx(null)}
                  className="excel-btn-secondary"
                >
                  Bekor qilish
                </button>
                <button type="submit" disabled={matSaving} className="excel-btn-primary">
                  {matSaving ? "Saqlanmoqda..." : "Saqlash va tanlash"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      </>
    );
  }

  if (tab === "expense") {
    return (
      <ExcelSheetFrame
        title="Material sarfi — Obyekt omboridan chiqim (1C Hujjat + Excel jadval)"
        rowCount={expenseRows.length}
        readyCount={readyExpense}
        saving={saving}
        error={error}
        onAddRow={expOps.addRows}
        onClear={expOps.clear}
        onBackToList={goToList}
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
                  <UnitQtyCell
                    mat={mat}
                    value={row.quantity}
                    inputUnit={row.input_unit}
                    ariaLabel={`Sarflangan miqdor (${idx + 1}-qator)`}
                    unitAriaLabel={`Sarf birligi (${idx + 1}-qator)`}
                    onQtyChange={(v) => {
                      const isBase = !row.input_unit || row.input_unit === mat?.unit;
                      const autoSec = isBase ? calcSecondary(v, mat) : row.secondary_quantity;
                      expOps.updateRow(idx, {
                        quantity: v,
                        ...(isBase && (autoSec || (mat && Number(mat.secondary_per_unit) > 0))
                          ? { secondary_quantity: autoSec }
                          : {}),
                      });
                    }}
                    onUnitChange={(nextUnit) => {
                      const conv = convertBetweenInputUnits(
                        mat,
                        row.input_unit || mat?.unit || "",
                        nextUnit,
                        row.quantity
                      );
                      expOps.updateRow(idx, {
                        input_unit: nextUnit,
                        quantity: conv.quantity,
                        secondary_quantity: nextUnit === mat?.unit ? calcSecondary(conv.quantity, mat) : "",
                      });
                    }}
                  />
                </td>
                <td>
                  <SecondaryOrPreviewCell
                    mat={mat}
                    quantity={row.quantity}
                    secondaryQuantity={row.secondary_quantity}
                    inputUnit={row.input_unit}
                    idx={idx}
                    onSecondaryChange={(v) => {
                      const autoPrimary = calcPrimary(v, mat);
                      expOps.updateRow(idx, {
                        secondary_quantity: v,
                        ...(autoPrimary ? { quantity: autoPrimary } : {}),
                      });
                    }}
                  />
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
    );
  }

  return (
    <ExcelSheetFrame
      title="Obyektlararo material ko'chirish (1C Hujjat + Excel jadval)"
      rowCount={transferRows.length}
      readyCount={readyTransfer}
      saving={saving}
      error={error}
      onAddRow={trOps.addRows}
      onClear={trOps.clear}
      onBackToList={goToList}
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
                <UnitQtyCell
                  mat={mat}
                  value={row.quantity}
                  inputUnit={row.input_unit}
                  ariaLabel={`Miqdor (${idx + 1}-qator)`}
                  unitAriaLabel={`Ko'chirish birligi (${idx + 1}-qator)`}
                  onQtyChange={(v) => {
                    const isBase = !row.input_unit || row.input_unit === mat?.unit;
                    const autoSec = isBase ? calcSecondary(v, mat) : row.secondary_quantity;
                    trOps.updateRow(idx, {
                      quantity: v,
                      ...(isBase && (autoSec || (mat && Number(mat.secondary_per_unit) > 0))
                        ? { secondary_quantity: autoSec }
                        : {}),
                    });
                  }}
                  onUnitChange={(nextUnit) => {
                    const conv = convertBetweenInputUnits(
                      mat,
                      row.input_unit || mat?.unit || "",
                      nextUnit,
                      row.quantity
                    );
                    trOps.updateRow(idx, {
                      input_unit: nextUnit,
                      quantity: conv.quantity,
                      secondary_quantity: nextUnit === mat?.unit ? calcSecondary(conv.quantity, mat) : "",
                    });
                  }}
                />
              </td>
              <td>
                <SecondaryOrPreviewCell
                  mat={mat}
                  quantity={row.quantity}
                  secondaryQuantity={row.secondary_quantity}
                  inputUnit={row.input_unit}
                  idx={idx}
                  onSecondaryChange={(v) => {
                    const autoPrimary = calcPrimary(v, mat);
                    trOps.updateRow(idx, {
                      secondary_quantity: v,
                      ...(autoPrimary ? { quantity: autoPrimary } : {}),
                    });
                  }}
                />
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
  );
}
