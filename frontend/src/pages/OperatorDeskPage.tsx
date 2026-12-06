import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Save } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, formatQty, todayISO } from "../utils/format";
import type {
  ConstructionProject,
  Currency,
  Material,
  MaterialCategory,
  Paginated,
  PaymentMethod,
  ProjectStock,
  Supplier,
} from "../types";

type DeskTab = "income" | "expense" | "transfer" | "payment" | "payroll" | "revenue";

const TAB_LABELS: [DeskTab, string][] = [
  ["income", "1. Mahsulot kirimi"],
  ["expense", "2. Mahsulot sarfi"],
  ["transfer", "3. Obyektlararo ko'chirish"],
  ["payment", "4. To'lov (Naqd/Shot)"],
  ["payroll", "5. Ishchilar haqi / Xarajat"],
  ["revenue", "6. Pul yig'imi"],
];

const DRAFT_PREFIX = "qurilish_erp_draft_v1_";
const DEFAULT_RATE = "12850";

function loadDraft<T>(key: string, fallback: T): { value: T; restored: boolean } {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + key);
    if (!raw) return { value: fallback, restored: false };
    return { value: { ...fallback, ...JSON.parse(raw) }, restored: true };
  } catch {
    return { value: fallback, restored: false };
  }
}

export function OperatorDeskPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);

  const initialTab = (searchParams.get("tab") as DeskTab) || "income";
  const [tab, setTab] = useState<DeskTab>(
    TAB_LABELS.some(([k]) => k === initialTab) ? initialTab : "income"
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [restoredNotice, setRestoredNotice] = useState(false);

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/")).data,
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
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/")).data,
  });
  const { data: stocks } = useQuery<ProjectStock[]>({
    queryKey: ["project-stocks"],
    queryFn: async () => (await apiClient.get("/warehouse/stocks/")).data,
  });

  const projects = projectsData?.results ?? [];
  const suppliers = suppliersData?.results ?? [];
  const matList = materials ?? [];
  const catList = categories ?? [];

  const defaultIncome = useMemo(
    () => ({
      project: selectedProjectId ? String(selectedProjectId) : "",
      material: "",
      supplier: "",
      quantity: "",
      secondary_quantity: "",
      size_spec: "",
      unit_price: "",
      currency: "UZS" as Currency,
      exchange_rate: DEFAULT_RATE,
      paid_amount_uzs: "0",
      payment_method: "BANK_TRANSFER" as PaymentMethod,
      invoice_number: "",
      date: todayISO(),
      notes: "",
    }),
    [selectedProjectId]
  );

  const defaultExpense = useMemo(
    () => ({
      project: selectedProjectId ? String(selectedProjectId) : "",
      material: "",
      quantity: "",
      secondary_quantity: "",
      block_or_floor: "",
      date: todayISO(),
      notes: "",
    }),
    [selectedProjectId]
  );

  const defaultTransfer = useMemo(
    () => ({
      from_project: selectedProjectId ? String(selectedProjectId) : "",
      to_project: "",
      material: "",
      quantity: "",
      secondary_quantity: "",
      date: todayISO(),
      notes: "",
    }),
    [selectedProjectId]
  );

  const defaultPayment = useMemo(
    () => ({
      project: selectedProjectId ? String(selectedProjectId) : "",
      supplier: "",
      category: "",
      amount: "",
      currency: "UZS" as Currency,
      exchange_rate: DEFAULT_RATE,
      payment_method: "BANK_TRANSFER" as PaymentMethod,
      date: todayISO(),
      notes: "",
    }),
    [selectedProjectId]
  );

  const defaultPayrollOrExp = useMemo(
    () => ({
      mode: "payroll" as "payroll" | "extra",
      project: selectedProjectId ? String(selectedProjectId) : "",
      worker_or_brigade_name: "",
      work_description: "",
      accrued_amount_uzs: "",
      paid_amount_uzs: "",
      expense_category: "EXTRA",
      title: "",
      amount: "",
      currency: "UZS" as Currency,
      exchange_rate: DEFAULT_RATE,
      payment_method: "CASH" as PaymentMethod,
      date: todayISO(),
      notes: "",
    }),
    [selectedProjectId]
  );

  const defaultRevenue = useMemo(
    () => ({
      project: selectedProjectId ? String(selectedProjectId) : "",
      source_type: "APARTMENT_SALE",
      payer_name: "",
      apartment_info: "",
      amount: "",
      currency: "UZS" as Currency,
      exchange_rate: DEFAULT_RATE,
      payment_method: "CASH" as PaymentMethod,
      date: todayISO(),
      notes: "",
    }),
    [selectedProjectId]
  );

  const [incForm, setIncForm] = useState(() => loadDraft("income", defaultIncome).value);
  const [expForm, setExpForm] = useState(() => loadDraft("expense", defaultExpense).value);
  const [trForm, setTrForm] = useState(() => loadDraft("transfer", defaultTransfer).value);
  const [payForm, setPayForm] = useState(() => loadDraft("payment", defaultPayment).value);
  const [prForm, setPrForm] = useState(() => loadDraft("payroll", defaultPayrollOrExp).value);
  const [revForm, setRevForm] = useState(() => loadDraft("revenue", defaultRevenue).value);

  useEffect(() => {
    const qTab = searchParams.get("tab") as DeskTab | null;
    if (qTab && TAB_LABELS.some(([k]) => k === qTab)) {
      setTab(qTab);
    }
  }, [searchParams]);

  useEffect(() => {
    setRestoredNotice(Boolean(localStorage.getItem(DRAFT_PREFIX + tab)));
    setError("");
  }, [tab]);

  // Sync sidebar project filter into forms that do not have an active draft
  useEffect(() => {
    const pid = selectedProjectId ? String(selectedProjectId) : "";
    if (!localStorage.getItem(DRAFT_PREFIX + "income")) setIncForm((p) => ({ ...p, project: pid }));
    if (!localStorage.getItem(DRAFT_PREFIX + "expense")) setExpForm((p) => ({ ...p, project: pid }));
    if (!localStorage.getItem(DRAFT_PREFIX + "transfer")) setTrForm((p) => ({ ...p, from_project: pid }));
    if (!localStorage.getItem(DRAFT_PREFIX + "payment")) setPayForm((p) => ({ ...p, project: pid }));
    if (!localStorage.getItem(DRAFT_PREFIX + "payroll")) setPrForm((p) => ({ ...p, project: pid }));
    if (!localStorage.getItem(DRAFT_PREFIX + "revenue")) setRevForm((p) => ({ ...p, project: pid }));
  }, [selectedProjectId]);

  const updateIncome = (patch: Partial<typeof incForm>) => {
    setIncForm((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(DRAFT_PREFIX + "income", JSON.stringify(next));
      return next;
    });
  };
  const updateExpense = (patch: Partial<typeof expForm>) => {
    setExpForm((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(DRAFT_PREFIX + "expense", JSON.stringify(next));
      return next;
    });
  };
  const updateTransfer = (patch: Partial<typeof trForm>) => {
    setTrForm((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(DRAFT_PREFIX + "transfer", JSON.stringify(next));
      return next;
    });
  };
  const updatePayment = (patch: Partial<typeof payForm>) => {
    setPayForm((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(DRAFT_PREFIX + "payment", JSON.stringify(next));
      return next;
    });
  };
  const updatePayroll = (patch: Partial<typeof prForm>) => {
    setPrForm((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(DRAFT_PREFIX + "payroll", JSON.stringify(next));
      return next;
    });
  };
  const updateRevenue = (patch: Partial<typeof revForm>) => {
    setRevForm((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(DRAFT_PREFIX + "revenue", JSON.stringify(next));
      return next;
    });
  };

  const clearCurrentDraft = () => {
    localStorage.removeItem(DRAFT_PREFIX + tab);
    setRestoredNotice(false);
    if (tab === "income") setIncForm(defaultIncome);
    if (tab === "expense") setExpForm(defaultExpense);
    if (tab === "transfer") setTrForm(defaultTransfer);
    if (tab === "payment") setPayForm(defaultPayment);
    if (tab === "payroll") setPrForm(defaultPayrollOrExp);
    if (tab === "revenue") setRevForm(defaultRevenue);
  };

  const selectedIncomeTotalUzs = useMemo(() => {
    const qty = Number(incForm.quantity || 0);
    const price = Number(incForm.unit_price || 0);
    const rate = incForm.currency === "USD" ? Number(incForm.exchange_rate || 1) : 1;
    return qty * price * rate;
  }, [incForm.quantity, incForm.unit_price, incForm.currency, incForm.exchange_rate]);

  const currentStockLookup = (projectIdStr: string, materialIdStr: string): ProjectStock | undefined => {
    if (!projectIdStr || !materialIdStr || !stocks) return undefined;
    return stocks.find(
      (s) => s.project === Number(projectIdStr) && s.material === Number(materialIdStr)
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      if (tab === "income") {
        await apiClient.post("/warehouse/incomes/", {
          project: Number(incForm.project),
          material: Number(incForm.material),
          supplier: Number(incForm.supplier),
          quantity: incForm.quantity,
          secondary_quantity: incForm.secondary_quantity || null,
          size_spec: incForm.size_spec,
          unit_price: incForm.unit_price,
          currency: incForm.currency,
          exchange_rate: incForm.currency === "USD" ? incForm.exchange_rate : "1.00",
          paid_amount_uzs: incForm.paid_amount_uzs || "0.00",
          payment_method: incForm.payment_method,
          invoice_number: incForm.invoice_number,
          date: incForm.date,
          notes: incForm.notes,
        });
        addToast("success", "Mahsulot kirimi muvaffaqiyatli saqlandi!");
      } else if (tab === "expense") {
        await apiClient.post("/warehouse/expenses/", {
          project: Number(expForm.project),
          material: Number(expForm.material),
          quantity: expForm.quantity,
          secondary_quantity: expForm.secondary_quantity || null,
          block_or_floor: expForm.block_or_floor,
          date: expForm.date,
          notes: expForm.notes,
        });
        addToast("success", "Mahsulot sarfi saqlandi va ombordan ayirildi!");
      } else if (tab === "transfer") {
        await apiClient.post("/warehouse/transfers/", {
          from_project: Number(trForm.from_project),
          to_project: Number(trForm.to_project),
          material: Number(trForm.material),
          quantity: trForm.quantity,
          secondary_quantity: trForm.secondary_quantity || null,
          date: trForm.date,
          notes: trForm.notes,
        });
        addToast("success", "Material obyektlararo muvaffaqiyatli ko'chirildi!");
      } else if (tab === "payment") {
        await apiClient.post("/finance/supplier-payments/", {
          project: Number(payForm.project),
          supplier: Number(payForm.supplier),
          category: Number(payForm.category),
          amount: payForm.amount,
          currency: payForm.currency,
          exchange_rate: payForm.currency === "USD" ? payForm.exchange_rate : "1.00",
          payment_method: payForm.payment_method,
          date: payForm.date,
          notes: payForm.notes,
        });
        addToast("success", "Yetkazib beruvchiga to'lov saqlandi!");
      } else if (tab === "payroll") {
        if (prForm.mode === "payroll") {
          await apiClient.post("/finance/payroll/", {
            project: Number(prForm.project),
            worker_or_brigade_name: prForm.worker_or_brigade_name,
            work_description: prForm.work_description,
            accrued_amount_uzs: prForm.accrued_amount_uzs || "0.00",
            paid_amount_uzs: prForm.paid_amount_uzs || "0.00",
            currency: "UZS",
            exchange_rate: "1.00",
            payment_method: prForm.payment_method,
            date: prForm.date,
            notes: prForm.notes,
          });
          addToast("success", "Ishchilar haqi yozuvi saqlandi!");
        } else {
          await apiClient.post("/finance/expenses/", {
            project: Number(prForm.project),
            category: prForm.expense_category,
            title: prForm.title,
            amount: prForm.amount,
            currency: prForm.currency,
            exchange_rate: prForm.currency === "USD" ? prForm.exchange_rate : "1.00",
            payment_method: prForm.payment_method,
            date: prForm.date,
            notes: prForm.notes,
          });
          addToast("success", "Qo'shimcha / kunlik xarajat saqlandi!");
        }
      } else if (tab === "revenue") {
        await apiClient.post("/finance/revenues/", {
          project: Number(revForm.project),
          source_type: revForm.source_type,
          payer_name: revForm.payer_name,
          apartment_info: revForm.apartment_info,
          amount: revForm.amount,
          currency: revForm.currency,
          exchange_rate: revForm.currency === "USD" ? revForm.exchange_rate : "1.00",
          payment_method: revForm.payment_method,
          date: revForm.date,
          notes: revForm.notes,
        });
        addToast("success", "Pul yig'imi (tushum) muvaffaqiyatli saqlandi!");
      }

      clearCurrentDraft();
      queryClient.invalidateQueries();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const expenseStock = currentStockLookup(expForm.project, expForm.material);
  const transferStock = currentStockLookup(trForm.from_project, trForm.material);

  return (
    <div className="space-y-3 max-w-5xl">
      <div className="border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[16px] font-bold text-gray-900">
            Operator Ish Stoli — Tezkor Kirim-Chiqim Kiritish
          </h1>
          <p className="text-[11px] text-gray-600">
            Barcha kiritilayotgan maydonlar avtomatik qoralama sifatida brauzerda saqlanadi (internet uzilishidan himoya).
          </p>
        </div>
        <button type="button" onClick={clearCurrentDraft} className="excel-btn-secondary text-[12px]">
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Formani tozalash</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap border-b border-[#D1D5DB] gap-1" role="tablist" aria-label="Kiritish turlari">
        {TAB_LABELS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setSearchParams({ tab: key });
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

      {restoredNotice && (
        <div className="border border-amber-500 bg-amber-50 text-amber-900 px-3 py-1.5 text-[12px] flex items-center justify-between">
          <span>
            <strong>Tugallanmagan qoralama tiklandi</strong> — avval kiritilgan ma&apos;lumotlar saqlab qolingan.
          </span>
          <button
            type="button"
            onClick={clearCurrentDraft}
            className="underline font-medium hover:text-amber-950"
          >
            Qoralamani o&apos;chirish
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border border-[#D1D5DB] bg-white p-4 space-y-4">
        {tab === "income" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="inc-project" className="block text-[12px] font-semibold mb-1">Loyiha *</label>
              <select
                id="inc-project"
                name="project"
                required
                value={incForm.project}
                onChange={(e) => updateIncome({ project: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inc-material" className="block text-[12px] font-semibold mb-1">Material *</label>
              <select
                id="inc-material"
                name="material"
                required
                value={incForm.material}
                onChange={(e) => updateIncome({ material: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {matList.map((m) => (
                  <option key={m.id} value={m.id}>[{m.category_name}] {m.name} ({m.unit})</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inc-supplier" className="block text-[12px] font-semibold mb-1">Yetkazib beruvchi *</label>
              <select
                id="inc-supplier"
                name="supplier"
                required
                value={incForm.supplier}
                onChange={(e) => updateIncome({ supplier: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inc-quantity" className="block text-[12px] font-semibold mb-1">Miqdor (kub/tonna/dona) *</label>
              <input
                id="inc-quantity"
                name="quantity"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={incForm.quantity}
                onChange={(e) => updateIncome({ quantity: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inc-sec-quantity" className="block text-[12px] font-semibold mb-1">Qo&apos;shimcha miqdor (moshin / xalta)</label>
              <input
                id="inc-sec-quantity"
                name="secondary_quantity"
                type="number"
                step="0.01"
                min="0"
                value={incForm.secondary_quantity}
                onChange={(e) => updateIncome({ secondary_quantity: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inc-size-spec" className="block text-[12px] font-semibold mb-1">Razmer (Plita uchun, masalan 600x120)</label>
              <input
                id="inc-size-spec"
                name="size_spec"
                type="text"
                value={incForm.size_spec}
                onChange={(e) => updateIncome({ size_spec: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            <div>
              <label htmlFor="inc-unit-price" className="block text-[12px] font-semibold mb-1">Birlik narxi *</label>
              <input
                id="inc-unit-price"
                name="unit_price"
                type="number"
                step="0.01"
                min="0"
                required
                value={incForm.unit_price}
                onChange={(e) => updateIncome({ unit_price: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inc-currency" className="block text-[12px] font-semibold mb-1">Valyuta va Kurs</label>
              <div className="flex gap-1.5">
                <select
                  id="inc-currency"
                  name="currency"
                  value={incForm.currency}
                  onChange={(e) => updateIncome({ currency: e.target.value as Currency })}
                  className="excel-input w-24"
                >
                  <option value="UZS">UZS</option>
                  <option value="USD">USD ($)</option>
                </select>
                {incForm.currency === "USD" && (
                  <input
                    id="inc-exchange-rate"
                    name="exchange_rate"
                    aria-label="USD valyuta kursi"
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={incForm.exchange_rate}
                    onChange={(e) => updateIncome({ exchange_rate: e.target.value })}
                    placeholder="USD kursi"
                    className="excel-input flex-1 text-right tabular-nums"
                  />
                )}
              </div>
            </div>
            <div>
              <span className="block text-[12px] font-semibold mb-1">Hisoblangan jami (UZS)</span>
              <div className="excel-input bg-[#F3F4F6] text-right font-bold tabular-nums">
                {formatMoney(selectedIncomeTotalUzs)} so&apos;m
              </div>
            </div>

            <div>
              <label htmlFor="inc-paid" className="block text-[12px] font-semibold mb-1">Hozir to&apos;langan summa (UZS)</label>
              <input
                id="inc-paid"
                name="paid_amount_uzs"
                type="number"
                step="0.01"
                min="0"
                value={incForm.paid_amount_uzs}
                onChange={(e) => updateIncome({ paid_amount_uzs: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="inc-payment-method" className="block text-[12px] font-semibold mb-1">To&apos;lov usuli</label>
              <select
                id="inc-payment-method"
                name="payment_method"
                value={incForm.payment_method}
                onChange={(e) => updateIncome({ payment_method: e.target.value as PaymentMethod })}
                className="excel-input w-full"
              >
                <option value="BANK_TRANSFER">Shotdan o&apos;tkazilgan pul</option>
                <option value="CASH">Naqd pul</option>
              </select>
            </div>
            <div>
              <label htmlFor="inc-date" className="block text-[12px] font-semibold mb-1">Sana *</label>
              <input
                id="inc-date"
                name="date"
                type="date"
                required
                value={incForm.date}
                onChange={(e) => updateIncome({ date: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            <div>
              <label htmlFor="inc-invoice" className="block text-[12px] font-semibold mb-1">Nakladnoy / Hujjat №</label>
              <input
                id="inc-invoice"
                name="invoice_number"
                type="text"
                value={incForm.invoice_number}
                onChange={(e) => updateIncome({ invoice_number: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="inc-notes" className="block text-[12px] font-semibold mb-1">Izoh</label>
              <input
                id="inc-notes"
                name="notes"
                type="text"
                value={incForm.notes}
                onChange={(e) => updateIncome({ notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
        )}

        {tab === "expense" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="exp-project" className="block text-[12px] font-semibold mb-1">Loyiha *</label>
              <select
                id="exp-project"
                name="exp_project"
                required
                value={expForm.project}
                onChange={(e) => updateExpense({ project: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="exp-material" className="block text-[12px] font-semibold mb-1">Material *</label>
              <select
                id="exp-material"
                name="exp_material"
                required
                value={expForm.material}
                onChange={(e) => updateExpense({ material: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {matList.map((m) => (
                  <option key={m.id} value={m.id}>[{m.category_name}] {m.name} ({m.unit})</option>
                ))}
              </select>
            </div>
            <div>
              <span className="block text-[12px] font-semibold mb-1">Ombordagi joriy qoldiq</span>
              <div className="excel-input bg-[#F3F4F6] font-bold tabular-nums text-[#107C41]">
                {expenseStock
                  ? `${formatQty(expenseStock.quantity_remaining)} ${expenseStock.material_unit}`
                  : "0 (Loyiha va materialni tanlang)"}
              </div>
            </div>

            <div>
              <label htmlFor="exp-quantity" className="block text-[12px] font-semibold mb-1">Sarflangan miqdor *</label>
              <input
                id="exp-quantity"
                name="exp_quantity"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={expForm.quantity}
                onChange={(e) => updateExpense({ quantity: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="exp-block" className="block text-[12px] font-semibold mb-1">Blok / Qavat (qayerda ishlatildi)</label>
              <input
                id="exp-block"
                name="block_or_floor"
                type="text"
                value={expForm.block_or_floor}
                onChange={(e) => updateExpense({ block_or_floor: e.target.value })}
                placeholder="Masalan: A-blok, 5-qavat"
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="exp-date" className="block text-[12px] font-semibold mb-1">Sana *</label>
              <input
                id="exp-date"
                name="exp_date"
                type="date"
                required
                value={expForm.date}
                onChange={(e) => updateExpense({ date: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="exp-notes" className="block text-[12px] font-semibold mb-1">Izoh</label>
              <input
                id="exp-notes"
                name="exp_notes"
                type="text"
                value={expForm.notes}
                onChange={(e) => updateExpense({ notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
        )}

        {tab === "transfer" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="tr-from" className="block text-[12px] font-semibold mb-1">Qaysi obyektdan *</label>
              <select
                id="tr-from"
                name="from_project"
                required
                value={trForm.from_project}
                onChange={(e) => updateTransfer({ from_project: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tr-to" className="block text-[12px] font-semibold mb-1">Qaysi obyektga *</label>
              <select
                id="tr-to"
                name="to_project"
                required
                value={trForm.to_project}
                onChange={(e) => updateTransfer({ to_project: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tr-material" className="block text-[12px] font-semibold mb-1">Material *</label>
              <select
                id="tr-material"
                name="tr_material"
                required
                value={trForm.material}
                onChange={(e) => updateTransfer({ material: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {matList.map((m) => (
                  <option key={m.id} value={m.id}>[{m.category_name}] {m.name} ({m.unit})</option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-[12px] font-semibold mb-1">Manba ombordagi qoldiq</span>
              <div className="excel-input bg-[#F3F4F6] font-bold tabular-nums text-[#107C41]">
                {transferStock
                  ? `${formatQty(transferStock.quantity_remaining)} ${transferStock.material_unit}`
                  : "0"}
              </div>
            </div>
            <div>
              <label htmlFor="tr-quantity" className="block text-[12px] font-semibold mb-1">Ko&apos;chiriladigan miqdor *</label>
              <input
                id="tr-quantity"
                name="tr_quantity"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={trForm.quantity}
                onChange={(e) => updateTransfer({ quantity: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="tr-date" className="block text-[12px] font-semibold mb-1">Sana *</label>
              <input
                id="tr-date"
                name="tr_date"
                type="date"
                required
                value={trForm.date}
                onChange={(e) => updateTransfer({ date: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div className="md:col-span-3">
              <label htmlFor="tr-notes" className="block text-[12px] font-semibold mb-1">Izoh</label>
              <input
                id="tr-notes"
                name="tr_notes"
                type="text"
                value={trForm.notes}
                onChange={(e) => updateTransfer({ notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
        )}

        {tab === "payment" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="pay-project" className="block text-[12px] font-semibold mb-1">Loyiha *</label>
              <select
                id="pay-project"
                name="pay_project"
                required
                value={payForm.project}
                onChange={(e) => updatePayment({ project: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pay-supplier" className="block text-[12px] font-semibold mb-1">Yetkazib beruvchi *</label>
              <select
                id="pay-supplier"
                name="pay_supplier"
                required
                value={payForm.supplier}
                onChange={(e) => updatePayment({ supplier: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pay-category" className="block text-[12px] font-semibold mb-1">Material kategoriyasi (karta) *</label>
              <select
                id="pay-category"
                name="pay_category"
                required
                value={payForm.category}
                onChange={(e) => updatePayment({ category: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {catList.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="pay-amount" className="block text-[12px] font-semibold mb-1">To&apos;lov summasi *</label>
              <input
                id="pay-amount"
                name="pay_amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={payForm.amount}
                onChange={(e) => updatePayment({ amount: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="pay-currency" className="block text-[12px] font-semibold mb-1">Valyuta / Kurs</label>
              <div className="flex gap-1.5">
                <select
                  id="pay-currency"
                  name="pay_currency"
                  value={payForm.currency}
                  onChange={(e) => updatePayment({ currency: e.target.value as Currency })}
                  className="excel-input w-24"
                >
                  <option value="UZS">UZS</option>
                  <option value="USD">USD</option>
                </select>
                {payForm.currency === "USD" && (
                  <input
                    id="pay-rate"
                    name="pay_exchange_rate"
                    aria-label="USD valyuta kursi"
                    type="number"
                    step="0.01"
                    required
                    value={payForm.exchange_rate}
                    onChange={(e) => updatePayment({ exchange_rate: e.target.value })}
                    className="excel-input flex-1 text-right tabular-nums"
                  />
                )}
              </div>
            </div>
            <div>
              <label htmlFor="pay-method" className="block text-[12px] font-semibold mb-1">To&apos;lov usuli *</label>
              <select
                id="pay-method"
                name="pay_method"
                value={payForm.payment_method}
                onChange={(e) => updatePayment({ payment_method: e.target.value as PaymentMethod })}
                className="excel-input w-full"
              >
                <option value="BANK_TRANSFER">Shotdan o&apos;tkazilgan pul</option>
                <option value="CASH">Naqd pul</option>
              </select>
            </div>

            <div>
              <label htmlFor="pay-date" className="block text-[12px] font-semibold mb-1">Sana *</label>
              <input
                id="pay-date"
                name="pay_date"
                type="date"
                required
                value={payForm.date}
                onChange={(e) => updatePayment({ date: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="pay-notes" className="block text-[12px] font-semibold mb-1">Izoh</label>
              <input
                id="pay-notes"
                name="pay_notes"
                type="text"
                value={payForm.notes}
                onChange={(e) => updatePayment({ notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
        )}

        {tab === "payroll" && (
          <div className="space-y-3">
            <div className="flex gap-2 border-b border-[#E5E7EB] pb-2" role="tablist" aria-label="Ishchi haqi yoki xarajat turi">
              <button
                type="button"
                role="tab"
                aria-selected={prForm.mode === "payroll"}
                onClick={() => updatePayroll({ mode: "payroll" })}
                className={prForm.mode === "payroll" ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                Ishchilar haqi (Brigada)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={prForm.mode === "extra"}
                onClick={() => updatePayroll({ mode: "extra" })}
                className={prForm.mode === "extra" ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                Qo&apos;shimcha / Kunlik xarajat
              </button>
            </div>

            {prForm.mode === "payroll" ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="pr-project" className="block text-[12px] font-semibold mb-1">Loyiha *</label>
                  <select
                    id="pr-project"
                    name="pr_project"
                    required
                    value={prForm.project}
                    onChange={(e) => updatePayroll({ project: e.target.value })}
                    className="excel-input w-full"
                  >
                    <option value="">Tanlang...</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="pr-worker" className="block text-[12px] font-semibold mb-1">Ishchi yoki brigada nomi *</label>
                  <input
                    id="pr-worker"
                    name="worker_or_brigade_name"
                    type="text"
                    required
                    value={prForm.worker_or_brigade_name}
                    onChange={(e) => updatePayroll({ worker_or_brigade_name: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="pr-work" className="block text-[12px] font-semibold mb-1">Bajarilgan ish tavsifi</label>
                  <input
                    id="pr-work"
                    name="work_description"
                    type="text"
                    value={prForm.work_description}
                    onChange={(e) => updatePayroll({ work_description: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="pr-accrued" className="block text-[12px] font-semibold mb-1">Hisoblangan haq (UZS)</label>
                  <input
                    id="pr-accrued"
                    name="accrued_amount_uzs"
                    type="number"
                    step="0.01"
                    min="0"
                    value={prForm.accrued_amount_uzs}
                    onChange={(e) => updatePayroll({ accrued_amount_uzs: e.target.value })}
                    className="excel-input w-full text-right tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pr-paid" className="block text-[12px] font-semibold mb-1">Berilgan pul (UZS)</label>
                  <input
                    id="pr-paid"
                    name="paid_amount_uzs"
                    type="number"
                    step="0.01"
                    min="0"
                    value={prForm.paid_amount_uzs}
                    onChange={(e) => updatePayroll({ paid_amount_uzs: e.target.value })}
                    className="excel-input w-full text-right tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pr-method" className="block text-[12px] font-semibold mb-1">To&apos;lov usuli</label>
                  <select
                    id="pr-method"
                    name="pr_method"
                    value={prForm.payment_method}
                    onChange={(e) => updatePayroll({ payment_method: e.target.value as PaymentMethod })}
                    className="excel-input w-full"
                  >
                    <option value="CASH">Naqd pul</option>
                    <option value="BANK_TRANSFER">Shotdan o&apos;tkazilgan pul</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pr-date" className="block text-[12px] font-semibold mb-1">Sana *</label>
                  <input
                    id="pr-date"
                    name="pr_date"
                    type="date"
                    required
                    value={prForm.date}
                    onChange={(e) => updatePayroll({ date: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="pr-notes" className="block text-[12px] font-semibold mb-1">Izoh</label>
                  <input
                    id="pr-notes"
                    name="pr_notes"
                    type="text"
                    value={prForm.notes}
                    onChange={(e) => updatePayroll({ notes: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="ext-project" className="block text-[12px] font-semibold mb-1">Loyiha *</label>
                  <select
                    id="ext-project"
                    name="ext_project"
                    required
                    value={prForm.project}
                    onChange={(e) => updatePayroll({ project: e.target.value })}
                    className="excel-input w-full"
                  >
                    <option value="">Tanlang...</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="ext-category" className="block text-[12px] font-semibold mb-1">Xarajat turi *</label>
                  <select
                    id="ext-category"
                    name="expense_category"
                    value={prForm.expense_category}
                    onChange={(e) => updatePayroll({ expense_category: e.target.value })}
                    className="excel-input w-full"
                  >
                    <option value="EXTRA">Qo&apos;shimcha xarajatlar</option>
                    <option value="MACHINERY">Texnika</option>
                    <option value="LOGISTICS">Transport</option>
                    <option value="UTILITIES">Kommunal</option>
                    <option value="OTHER">Boshqa</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ext-title" className="block text-[12px] font-semibold mb-1">Xarajat nomi *</label>
                  <input
                    id="ext-title"
                    name="ext_title"
                    type="text"
                    required
                    value={prForm.title}
                    onChange={(e) => updatePayroll({ title: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="ext-amount" className="block text-[12px] font-semibold mb-1">Summa *</label>
                  <input
                    id="ext-amount"
                    name="ext_amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={prForm.amount}
                    onChange={(e) => updatePayroll({ amount: e.target.value })}
                    className="excel-input w-full text-right tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="ext-currency" className="block text-[12px] font-semibold mb-1">Valyuta / Kurs</label>
                  <div className="flex gap-1.5">
                    <select
                      id="ext-currency"
                      name="ext_currency"
                      value={prForm.currency}
                      onChange={(e) => updatePayroll({ currency: e.target.value as Currency })}
                      className="excel-input w-24"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD</option>
                    </select>
                    {prForm.currency === "USD" && (
                      <input
                        id="ext-rate"
                        name="ext_exchange_rate"
                        aria-label="USD valyuta kursi"
                        type="number"
                        step="0.01"
                        required
                        value={prForm.exchange_rate}
                        onChange={(e) => updatePayroll({ exchange_rate: e.target.value })}
                        className="excel-input flex-1 text-right tabular-nums"
                      />
                    )}
                  </div>
                </div>
                <div>
                  <label htmlFor="ext-method" className="block text-[12px] font-semibold mb-1">To&apos;lov usuli</label>
                  <select
                    id="ext-method"
                    name="ext_method"
                    value={prForm.payment_method}
                    onChange={(e) => updatePayroll({ payment_method: e.target.value as PaymentMethod })}
                    className="excel-input w-full"
                  >
                    <option value="CASH">Naqd pul</option>
                    <option value="BANK_TRANSFER">Shotdan o&apos;tkazilgan pul</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ext-date" className="block text-[12px] font-semibold mb-1">Sana *</label>
                  <input
                    id="ext-date"
                    name="ext_date"
                    type="date"
                    required
                    value={prForm.date}
                    onChange={(e) => updatePayroll({ date: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="ext-notes" className="block text-[12px] font-semibold mb-1">Izoh</label>
                  <input
                    id="ext-notes"
                    name="ext_notes"
                    type="text"
                    value={prForm.notes}
                    onChange={(e) => updatePayroll({ notes: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "revenue" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="rev-project" className="block text-[12px] font-semibold mb-1">Loyiha *</label>
              <select
                id="rev-project"
                name="rev_project"
                required
                value={revForm.project}
                onChange={(e) => updateRevenue({ project: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Tanlang...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rev-source" className="block text-[12px] font-semibold mb-1">Tushum manbai *</label>
              <select
                id="rev-source"
                name="source_type"
                value={revForm.source_type}
                onChange={(e) => updateRevenue({ source_type: e.target.value })}
                className="excel-input w-full"
              >
                <option value="APARTMENT_SALE">Kvartira sotish</option>
                <option value="INVESTOR">Investor ulushi</option>
                <option value="LOAN">Qarz / Kredit</option>
                <option value="OTHER">Boshqa tushum</option>
              </select>
            </div>
            <div>
              <label htmlFor="rev-payer" className="block text-[12px] font-semibold mb-1">To&apos;lovchi (Xaridor / Investor) *</label>
              <input
                id="rev-payer"
                name="payer_name"
                type="text"
                required
                value={revForm.payer_name}
                onChange={(e) => updateRevenue({ payer_name: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            <div>
              <label htmlFor="rev-apt" className="block text-[12px] font-semibold mb-1">Kvartira / Shartnoma ma&apos;lumoti</label>
              <input
                id="rev-apt"
                name="apartment_info"
                type="text"
                value={revForm.apartment_info}
                onChange={(e) => updateRevenue({ apartment_info: e.target.value })}
                placeholder="Masalan: B-blok, 7-qavat, 38-kv"
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="rev-amount" className="block text-[12px] font-semibold mb-1">Summa *</label>
              <input
                id="rev-amount"
                name="rev_amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={revForm.amount}
                onChange={(e) => updateRevenue({ amount: e.target.value })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="rev-currency" className="block text-[12px] font-semibold mb-1">Valyuta / Kurs</label>
              <div className="flex gap-1.5">
                <select
                  id="rev-currency"
                  name="rev_currency"
                  value={revForm.currency}
                  onChange={(e) => updateRevenue({ currency: e.target.value as Currency })}
                  className="excel-input w-24"
                >
                  <option value="UZS">UZS</option>
                  <option value="USD">USD ($)</option>
                </select>
                {revForm.currency === "USD" && (
                  <input
                    id="rev-rate"
                    name="rev_exchange_rate"
                    aria-label="USD valyuta kursi"
                    type="number"
                    step="0.01"
                    required
                    value={revForm.exchange_rate}
                    onChange={(e) => updateRevenue({ exchange_rate: e.target.value })}
                    className="excel-input flex-1 text-right tabular-nums"
                  />
                )}
              </div>
            </div>

            <div>
              <label htmlFor="rev-method" className="block text-[12px] font-semibold mb-1">Kassa / Shot *</label>
              <select
                id="rev-method"
                name="rev_method"
                value={revForm.payment_method}
                onChange={(e) => updateRevenue({ payment_method: e.target.value as PaymentMethod })}
                className="excel-input w-full"
              >
                <option value="CASH">Naqd pul (Kassa)</option>
                <option value="BANK_TRANSFER">Shotga tushgan pul (Bank)</option>
              </select>
            </div>
            <div>
              <label htmlFor="rev-date" className="block text-[12px] font-semibold mb-1">Sana *</label>
              <input
                id="rev-date"
                name="rev_date"
                type="date"
                required
                value={revForm.date}
                onChange={(e) => updateRevenue({ date: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="rev-notes" className="block text-[12px] font-semibold mb-1">Izoh</label>
              <input
                id="rev-notes"
                name="rev_notes"
                type="text"
                value={revForm.notes}
                onChange={(e) => updateRevenue({ notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#D1D5DB]">
          <button type="submit" disabled={saving} className="excel-btn-primary px-5 py-2">
            <Save className="w-4 h-4" />
            <span>{saving ? "Saqlanmoqda..." : "Saqlash"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
