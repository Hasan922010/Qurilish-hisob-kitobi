import { useQuery } from "@tanstack/react-query";
import { apiClient } from "../../api/client";
import { CatalogSelect } from "../CatalogSelect";
import { NumericInput } from "../NumericInput";
import { type SelectOption } from "../SearchableSelect";
import { formatMoney } from "../../utils/format";
import type { Brigade, ExpenseType } from "../../types";
import { calcUzs, ExcelSheetFrame, RowActionButtons } from "./ExcelSheetFrame";
import {
  OneCHeaderStrip,
  type CurrencyDocHeader,
  type DocOps,
  type ExtraExpenseRow,
  type PaymentRow,
  type PayrollDocHeader,
  type PayrollRow,
  type RevenueRow,
  type SubmitAtomicDocFn,
} from "./DeskCommon";

interface DeskFinanceSheetsProps {
  tab: "payment" | "payroll" | "revenue";
  payrollMode: "payroll" | "extra";
  setPayrollMode: (mode: "payroll" | "extra") => void;
  saving: boolean;
  error: string;
  projectOptions: SelectOption[];
  supplierOptions: SelectOption[];
  categoryOptions: SelectOption[];
  brigades: Brigade[];
  brigadeOptions: SelectOption[];
  submitAtomicDoc: SubmitAtomicDocFn;
  goToList: () => void;
  paymentDoc: CurrencyDocHeader;
  paymentRows: PaymentRow[];
  payOps: DocOps<CurrencyDocHeader, PaymentRow>;
  readyPayment: number;
  payTotalSum: number;
  payrollDoc: PayrollDocHeader;
  payrollRows: PayrollRow[];
  prOps: DocOps<PayrollDocHeader, PayrollRow>;
  readyPayroll: number;
  prAccruedSum: number;
  prPaidSum: number;
  extraDoc: CurrencyDocHeader;
  extraRows: ExtraExpenseRow[];
  extOps: DocOps<CurrencyDocHeader, ExtraExpenseRow>;
  readyExtra: number;
  extTotalSum: number;
  revenueDoc: CurrencyDocHeader;
  revenueRows: RevenueRow[];
  revOps: DocOps<CurrencyDocHeader, RevenueRow>;
  readyRevenue: number;
  revTotalSum: number;
}

export function DeskFinanceSheets({
  tab,
  payrollMode,
  setPayrollMode,
  saving,
  error,
  projectOptions,
  supplierOptions,
  categoryOptions,
  brigades,
  brigadeOptions,
  submitAtomicDoc,
  goToList,
  paymentDoc,
  paymentRows,
  payOps,
  readyPayment,
  payTotalSum,
  payrollDoc,
  payrollRows,
  prOps,
  readyPayroll,
  prAccruedSum,
  prPaidSum,
  extraDoc,
  extraRows,
  extOps,
  readyExtra,
  extTotalSum,
  revenueDoc,
  revenueRows,
  revOps,
  readyRevenue,
  revTotalSum,
}: DeskFinanceSheetsProps) {
  const { data: expenseTypes } = useQuery<ExpenseType[]>({
    queryKey: ["expense-types"],
    queryFn: async () => (await apiClient.get("/finance/expense-types/")).data,
  });
  const expTypeOptions =
    expenseTypes && expenseTypes.length > 0
      ? expenseTypes.map((et) => ({ code: et.code, name: et.name }))
      : [
          { code: "EXTRA", name: "Qo'shimcha xarajatlar" },
          { code: "MACHINERY", name: "Texnika" },
          { code: "LOGISTICS", name: "Transport" },
          { code: "UTILITIES", name: "Kommunal" },
          { code: "OTHER", name: "Boshqa" },
        ];

  if (tab === "payment") {
    return (
      <ExcelSheetFrame
        title="Yetkazib beruvchiga qarz to'lash (1C Hujjat + Excel jadval)"
        rowCount={paymentRows.length}
        readyCount={readyPayment}
        saving={saving}
        error={error}
        onAddRow={payOps.addRows}
        onClear={payOps.clear}
        onBackToList={goToList}
        onSubmit={(e) => {
          e.preventDefault();
          submitAtomicDoc({
            endpoint: "/finance/supplier-payments/batch/",
            rows: paymentRows,
            isTouched: (r) => Boolean(r.supplier || r.category || r.amount),
            validate: (activeRows) => {
              if (!paymentDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
              if (!paymentDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
              if (paymentDoc.currency === "USD" && !(Number(paymentDoc.exchange_rate) > 0)) {
                return "Hujjat sarlavhasi: USD kursini kiriting.";
              }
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
                  <CatalogSelect
                    kind="supplier"
                    ariaLabel={`Yetkazib beruvchi (${idx + 1}-qator)`}
                    value={row.supplier}
                    onChange={(v) => payOps.updateRow(idx, { supplier: v })}
                    options={supplierOptions}
                    searchPlaceholder="Yetkazib beruvchi..."
                  />
                </td>
                <td>
                  <CatalogSelect
                    kind="category"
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
    );
  }

  if (tab === "payroll" && payrollMode === "payroll") {
    return (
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
        onBackToList={goToList}
        onSubmit={(e) => {
          e.preventDefault();
          submitAtomicDoc({
            endpoint: "/finance/payroll/batch/",
            rows: payrollRows,
            isTouched: (r) => Boolean(r.brigade || r.worker_or_brigade_name || r.accrued_amount_uzs || r.paid_amount_uzs),
            validate: (activeRows) => {
              if (!payrollDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
              if (!payrollDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
              for (let i = 0; i < activeRows.length; i++) {
                const r = activeRows[i];
                if (!r.brigade && !r.worker_or_brigade_name.trim()) {
                  return `${i + 1}-qator: Brigadani tanlang.`;
                }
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
                brigade: r.brigade ? Number(r.brigade) : null,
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
                  <CatalogSelect
                    kind="brigade"
                    ariaLabel={`Brigada (${idx + 1}-qator)`}
                    value={row.brigade}
                    onChange={(v) => {
                      const br = brigades.find((b) => String(b.id) === v);
                      prOps.updateRow(idx, {
                        brigade: v,
                        worker_or_brigade_name: br?.name ?? "",
                      });
                    }}
                    options={brigadeOptions}
                    placeholder="Brigadani tanlang..."
                    searchPlaceholder="Brigada izlash..."
                  />
                </td>
                <td>
                  <input
                    id={`pr-work-${idx}`}
                    name={`pr-work-${idx}`}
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
    );
  }

  if (tab === "payroll" && payrollMode === "extra") {
    return (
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
        onBackToList={goToList}
        onSubmit={(e) => {
          e.preventDefault();
          submitAtomicDoc({
            endpoint: "/finance/expenses/batch/",
            rows: extraRows,
            isTouched: (r) => Boolean(r.title || r.amount),
            validate: (activeRows) => {
              if (!extraDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
              if (!extraDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
              if (extraDoc.currency === "USD" && !(Number(extraDoc.exchange_rate) > 0)) {
                return "Hujjat sarlavhasi: USD kursini kiriting.";
              }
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
                  <CatalogSelect
                    kind="expense_type"
                    ariaLabel={`Xarajat turi (${idx + 1}-qator)`}
                    value={row.expense_category}
                    onChange={(v) => extOps.updateRow(idx, { expense_category: v })}
                    options={expTypeOptions.map((et) => ({
                      value: et.code,
                      label: et.name,
                      keywords: et.code,
                    }))}
                    searchPlaceholder="Xarajat turi izlash..."
                  />
                </td>
                <td>
                  <input
                    id={`ext-title-${idx}`}
                    name={`ext-title-${idx}`}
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
    );
  }

  return (
    <ExcelSheetFrame
      title="Pul yig'imi / Kvartira sotish va investitsiya (1C Hujjat + Excel jadval)"
      rowCount={revenueRows.length}
      readyCount={readyRevenue}
      saving={saving}
      error={error}
      onAddRow={revOps.addRows}
      onClear={revOps.clear}
      onBackToList={goToList}
      onSubmit={(e) => {
        e.preventDefault();
        submitAtomicDoc({
          endpoint: "/finance/revenues/batch/",
          rows: revenueRows,
          isTouched: (r) => Boolean(r.payer_name || r.amount || r.apartment_info),
          validate: (activeRows) => {
            if (!revenueDoc.project) return "Hujjat sarlavhasi: Loyihani tanlang.";
            if (!revenueDoc.date) return "Hujjat sarlavhasi: Sanani kiriting.";
            if (revenueDoc.currency === "USD" && !(Number(revenueDoc.exchange_rate) > 0)) {
              return "Hujjat sarlavhasi: USD kursini kiriting.";
            }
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
                  id={`rev-source-${idx}`}
                  name={`rev-source-${idx}`}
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
                  id={`rev-payer-${idx}`}
                  name={`rev-payer-${idx}`}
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
                  id={`rev-apt-${idx}`}
                  name={`rev-apt-${idx}`}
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
  );
}
