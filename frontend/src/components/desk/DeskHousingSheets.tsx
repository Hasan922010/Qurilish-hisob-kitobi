import { CatalogSelect } from "../CatalogSelect";
import { NumericInput } from "../NumericInput";
import { SearchableSelect, type SelectOption } from "../SearchableSelect";
import { formatMoney } from "../../utils/format";
import { calcUzs, ExcelSheetFrame, RowActionButtons } from "./ExcelSheetFrame";
import type {
  AllowanceRow,
  HousePaymentRow,
  HousePurchaseRow,
  SheetOps,
  SubmitAtomicDocFn,
} from "./DeskCommon";
import type { Currency, HousePurchase, PaymentMethod } from "../../types";

interface DeskHousingSheetsProps {
  mode: "houses" | "rent";
  housingSub: "house_purchase" | "house_payment";
  setHousingSub: (sub: "house_purchase" | "house_payment") => void;
  onCreateHouse?: () => void;
  saving: boolean;
  error: string;
  projectOptions: SelectOption[];
  houseList: HousePurchase[];
  houseOptions: SelectOption[];
  submitAtomicDoc: SubmitAtomicDocFn;
  goToList: () => void;
  houseRows: HousePurchaseRow[];
  hpOps: SheetOps<HousePurchaseRow>;
  readyHouse: number;
  housePayRows: HousePaymentRow[];
  hppOps: SheetOps<HousePaymentRow>;
  readyHousePay: number;
  allowanceRows: AllowanceRow[];
  aaOps: SheetOps<AllowanceRow>;
  readyAllowance: number;
}

export function DeskHousingSheets({
  mode,
  housingSub,
  setHousingSub,
  onCreateHouse,
  saving,
  error,
  projectOptions,
  houseList,
  houseOptions,
  submitAtomicDoc,
  goToList,
  houseRows,
  hpOps,
  readyHouse,
  housePayRows,
  hppOps,
  readyHousePay,
  allowanceRows,
  aaOps,
  readyAllowance,
}: DeskHousingSheetsProps) {
  const subHeader = (
    <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5" role="radiogroup" aria-label="Uylar kiritish turi">
      {(
        [
          ["house_purchase", "Sotib olingan uy"],
          ["house_payment", "Uyga bo'lib to'lash"],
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

  if (mode === "houses" && housingSub === "house_purchase") {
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
        onBackToList={goToList}
        onSubmit={(e) => {
          e.preventDefault();
          submitAtomicDoc({
            endpoint: "/finance/house-purchases/batch/",
            rows: houseRows,
            isTouched: (r) => Boolean(r.owner_name || r.house_address || r.agreed_price || r.notes),
            validate: (activeRows) => {
              for (let i = 0; i < activeRows.length; i++) {
                const r = activeRows[i];
                if (!r.project) return `${i + 1}-qator: Loyihani tanlang.`;
                if (!r.owner_name.trim()) return `${i + 1}-qator: Uy egasini kiriting.`;
                if (!r.house_address.trim()) return `${i + 1}-qator: Uy manzilini kiriting.`;
                if (!(Number(r.agreed_price) > 0)) return `${i + 1}-qator: Kelishilgan narxni kiriting.`;
                if (r.currency === "USD" && !(Number(r.exchange_rate) > 0)) return `${i + 1}-qator: USD kursini kiriting.`;
              }
              return null;
            },
            buildPayload: (activeRows) => ({
              project: Number(activeRows[0].project),
              date: activeRows[0].date,
              notes: activeRows[0].notes || "",
              items: activeRows.map((r) => ({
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
              })),
            }),
            clearFn: hpOps.clear,
            successNoun: "sotib olingan uy",
          });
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
                  <CatalogSelect
                    kind="project"
                    ariaLabel={`Loyiha (${idx + 1}-qator)`}
                    value={row.project}
                    onChange={(v) => hpOps.updateRow(idx, { project: v })}
                    options={projectOptions}
                  />
                </td>
                <td>
                  <input
                    id={`hp-owner-${idx}`}
                    name={`hp-owner-${idx}`}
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
                    id={`hp-addr-${idx}`}
                    name={`hp-addr-${idx}`}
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
                    id={`hp-cadastral-${idx}`}
                    name={`hp-cadastral-${idx}`}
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
                      id={`hp-currency-${idx}`}
                      name={`hp-currency-${idx}`}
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
                    id={`hp-method-${idx}`}
                    name={`hp-method-${idx}`}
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
                    id={`hp-date-${idx}`}
                    name={`hp-date-${idx}`}
                    aria-label={`Sana (${idx + 1}-qator)`}
                    type="date"
                    value={row.date}
                    onChange={(e) => hpOps.updateRow(idx, { date: e.target.value })}
                    className="excel-cell-input"
                  />
                </td>
                <td>
                  <input
                    id={`hp-notes-${idx}`}
                    name={`hp-notes-${idx}`}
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

  if (mode === "houses" && housingSub === "house_payment") {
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
        onBackToList={goToList}
        onSubmit={(e) => {
          e.preventDefault();
          submitAtomicDoc({
            endpoint: "/finance/house-purchase-payments/batch/",
            rows: housePayRows,
            isTouched: (r) => Boolean(r.house_purchase || r.amount || r.notes),
            validate: (activeRows) => {
              for (let i = 0; i < activeRows.length; i++) {
                const r = activeRows[i];
                if (!r.house_purchase) return `${i + 1}-qator: Uyni tanlang.`;
                if (!(Number(r.amount) > 0)) return `${i + 1}-qator: To'lov summasini kiriting.`;
                if (r.currency === "USD" && !(Number(r.exchange_rate) > 0)) return `${i + 1}-qator: USD kursini kiriting.`;
              }
              return null;
            },
            buildPayload: (activeRows) => {
              const firstHouse = houseList.find((h) => String(h.id) === activeRows[0].house_purchase);
              return {
                project: firstHouse?.project ?? undefined,
                date: activeRows[0].date,
                notes: activeRows[0].notes || "",
                items: activeRows.map((r) => ({
                  house_purchase: Number(r.house_purchase),
                  amount: r.amount,
                  currency: r.currency,
                  exchange_rate: r.currency === "USD" ? r.exchange_rate : "1.00",
                  payment_method: r.payment_method,
                  date: r.date,
                  notes: r.notes,
                })),
              };
            },
            clearFn: hppOps.clear,
            successNoun: "uy to'lovi",
          });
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
                    onCreateNew={() => setHousingSub("house_purchase")}
                    createNewLabel="Yangi uy rasmiylashtirish"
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
                        onClick={() => hppOps.updateRow(idx, { currency: "UZS", amount: String(Number(found.debt_uzs)) })}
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
                      id={`hpp-currency-${idx}`}
                      name={`hpp-currency-${idx}`}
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
                    id={`hpp-method-${idx}`}
                    name={`hpp-method-${idx}`}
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
                    id={`hpp-date-${idx}`}
                    name={`hpp-date-${idx}`}
                    aria-label={`Sana (${idx + 1}-qator)`}
                    type="date"
                    value={row.date}
                    onChange={(e) => hppOps.updateRow(idx, { date: e.target.value })}
                    className="excel-cell-input"
                  />
                </td>
                <td>
                  <input
                    id={`hpp-notes-${idx}`}
                    name={`hpp-notes-${idx}`}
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
      rowCount={allowanceRows.length}
      readyCount={readyAllowance}
      saving={saving}
      error={error}
      onAddRow={aaOps.addRows}
      onClear={aaOps.clear}
      onBackToList={goToList}
      onSubmit={(e) => {
        e.preventDefault();
        submitAtomicDoc({
          endpoint: "/finance/apartment-allowances/batch/",
          rows: allowanceRows,
          isTouched: (r) => Boolean(r.recipient_name || r.house_purchase || r.amount || r.notes),
          validate: (activeRows) => {
            for (let i = 0; i < activeRows.length; i++) {
              const r = activeRows[i];
              if (!r.project) return `${i + 1}-qator: Loyihani tanlang.`;
              if (!r.recipient_name.trim() && !r.house_purchase) return `${i + 1}-qator: Oluvchini kiriting.`;
              if (!(Number(r.amount) > 0)) return `${i + 1}-qator: Summani kiriting.`;
              if (r.currency === "USD" && !(Number(r.exchange_rate) > 0)) return `${i + 1}-qator: USD kursini kiriting.`;
            }
            return null;
          },
          buildPayload: (activeRows) => ({
            project: Number(activeRows[0].project),
            date: activeRows[0].date,
            notes: activeRows[0].notes || "",
            items: activeRows.map((r) => ({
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
            })),
          }),
          clearFn: aaOps.clear,
          successNoun: "kvartira puli",
        });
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
                <CatalogSelect
                  kind="project"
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
                  onCreateNew={() => (onCreateHouse ? onCreateHouse() : setHousingSub("house_purchase"))}
                  createNewLabel="Yangi uy rasmiylashtirish"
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
                  id={`aa-recipient-${idx}`}
                  name={`aa-recipient-${idx}`}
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
                  id={`aa-month-${idx}`}
                  name={`aa-month-${idx}`}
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
                    id={`aa-currency-${idx}`}
                    name={`aa-currency-${idx}`}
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
                  id={`aa-method-${idx}`}
                  name={`aa-method-${idx}`}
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
                  id={`aa-date-${idx}`}
                  name={`aa-date-${idx}`}
                  aria-label={`Sana (${idx + 1}-qator)`}
                  type="date"
                  value={row.date}
                  onChange={(e) => aaOps.updateRow(idx, { date: e.target.value })}
                  className="excel-cell-input"
                />
              </td>
              <td>
                <input
                  id={`aa-notes-${idx}`}
                  name={`aa-notes-${idx}`}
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
}
