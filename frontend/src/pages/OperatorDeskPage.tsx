import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Save } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { NumericInput } from "../components/NumericInput";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, formatQty, todayISO } from "../utils/format";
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

type DeskTab = "income" | "expense" | "transfer" | "payment" | "payroll" | "housing" | "revenue";

const TAB_LABELS: [DeskTab, string][] = [
  ["income", "Kirim"],
  ["expense", "Sarf"],
  ["transfer", "Ko'chirish"],
  ["payment", "To'lov"],
  ["payroll", "Ish haqi / Xarajat"],
  ["housing", "Uylar / Ijara"],
  ["revenue", "Pul yig'imi"],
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

function PaymentMethodToggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: PaymentMethod;
  onChange: (next: PaymentMethod) => void;
}) {
  return (
    <div>
      <span className="block text-[12px] font-semibold text-slate-700 mb-1">{label}</span>
      <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label={label}>
        <button
          type="button"
          role="radio"
          aria-checked={value === "CASH"}
          onClick={() => onChange("CASH")}
          className={
            value === "CASH"
              ? "excel-btn-primary justify-center"
              : "excel-btn-secondary justify-center"
          }
        >
          Naqd pul
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={value === "BANK_TRANSFER"}
          onClick={() => onChange("BANK_TRANSFER")}
          className={
            value === "BANK_TRANSFER"
              ? "excel-btn-primary justify-center"
              : "excel-btn-secondary justify-center"
          }
        >
          Shotdan
        </button>
      </div>
    </div>
  );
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
  const { data: housesData } = useQuery<Paginated<HousePurchase>>({
    queryKey: ["house-purchases", "active-for-desk"],
    queryFn: async () =>
      (await apiClient.get("/finance/house-purchases/", { params: { is_cancelled: false } })).data,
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
  const effectiveRate = sysSettings?.default_usd_rate
    ? String(Number(sysSettings.default_usd_rate))
    : DEFAULT_RATE;
  const effectiveCurrency: Currency = sysSettings?.default_currency ?? "UZS";

  const preferredProjectId =
    selectedProjectId ? String(selectedProjectId) : projects.length === 1 ? String(projects[0].id) : "";

  const defaultIncome = useMemo(
    () => ({
      project: preferredProjectId,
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
    [preferredProjectId]
  );

  const defaultExpense = useMemo(
    () => ({
      project: preferredProjectId,
      material: "",
      quantity: "",
      secondary_quantity: "",
      block_or_floor: "",
      date: todayISO(),
      notes: "",
    }),
    [preferredProjectId]
  );

  const defaultTransfer = useMemo(
    () => ({
      from_project: preferredProjectId,
      to_project: "",
      material: "",
      quantity: "",
      secondary_quantity: "",
      date: todayISO(),
      notes: "",
    }),
    [preferredProjectId]
  );

  const defaultPayment = useMemo(
    () => ({
      project: preferredProjectId,
      supplier: "",
      category: "",
      amount: "",
      currency: "UZS" as Currency,
      exchange_rate: DEFAULT_RATE,
      payment_method: "BANK_TRANSFER" as PaymentMethod,
      date: todayISO(),
      notes: "",
    }),
    [preferredProjectId]
  );

  const defaultPayrollOrExp = useMemo(
    () => ({
      mode: "payroll" as "payroll" | "extra",
      project: preferredProjectId,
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
    [preferredProjectId]
  );

  const defaultRevenue = useMemo(
    () => ({
      project: preferredProjectId,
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
    [preferredProjectId]
  );

  const defaultHousing = useMemo(
    () => ({
      subType: "house_purchase" as "house_purchase" | "house_payment" | "allowance",
      project: preferredProjectId,
      owner_name: "",
      owner_phone: "",
      house_address: "",
      cadastral_number: "",
      agreed_price: "",
      paid_amount_uzs: "0",
      house_purchase: "",
      recipient_name: "",
      recipient_phone: "",
      period_month: todayISO().slice(0, 7),
      amount: "",
      currency: "UZS" as Currency,
      exchange_rate: DEFAULT_RATE,
      payment_method: "CASH" as PaymentMethod,
      date: todayISO(),
      notes: "",
    }),
    [preferredProjectId]
  );

  const [incForm, setIncForm] = useState(() => loadDraft("income", defaultIncome).value);
  const [expForm, setExpForm] = useState(() => loadDraft("expense", defaultExpense).value);
  const [trForm, setTrForm] = useState(() => loadDraft("transfer", defaultTransfer).value);
  const [payForm, setPayForm] = useState(() => loadDraft("payment", defaultPayment).value);
  const [prForm, setPrForm] = useState(() => loadDraft("payroll", defaultPayrollOrExp).value);
  const [houseForm, setHouseForm] = useState(() => loadDraft("housing", defaultHousing).value);
  const [revForm, setRevForm] = useState(() => loadDraft("revenue", defaultRevenue).value);

  useEffect(() => {
    const qTab = searchParams.get("tab") as DeskTab | null;
    if (qTab && TAB_LABELS.some(([k]) => k === qTab)) {
      setTab(qTab);
    }
    const qSub = searchParams.get("sub");
    const qHouse = searchParams.get("house");
    if (qTab === "housing" && (qSub === "house_purchase" || qSub === "house_payment" || qSub === "allowance")) {
      setHouseForm((prev) => ({
        ...prev,
        subType: qSub,
        ...(qHouse ? { house_purchase: qHouse } : {}),
      }));
    }
  }, [searchParams]);

  useEffect(() => {
    setRestoredNotice(Boolean(localStorage.getItem(DRAFT_PREFIX + tab)));
    setError("");
  }, [tab]);

  useEffect(() => {
    if (!sysSettings) return;
    if (!localStorage.getItem(DRAFT_PREFIX + "income")) {
      setIncForm((p) => ({ ...p, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    }
    if (!localStorage.getItem(DRAFT_PREFIX + "payment")) {
      setPayForm((p) => ({ ...p, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    }
    if (!localStorage.getItem(DRAFT_PREFIX + "payroll")) {
      setPrForm((p) => ({ ...p, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    }
    if (!localStorage.getItem(DRAFT_PREFIX + "housing")) {
      setHouseForm((p) => ({ ...p, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    }
    if (!localStorage.getItem(DRAFT_PREFIX + "revenue")) {
      setRevForm((p) => ({ ...p, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    }
  }, [sysSettings, effectiveCurrency, effectiveRate]);

  useEffect(() => {
    if (!preferredProjectId) return;
    if (!localStorage.getItem(DRAFT_PREFIX + "income")) setIncForm((p) => ({ ...p, project: preferredProjectId }));
    if (!localStorage.getItem(DRAFT_PREFIX + "expense")) setExpForm((p) => ({ ...p, project: preferredProjectId }));
    if (!localStorage.getItem(DRAFT_PREFIX + "transfer")) setTrForm((p) => ({ ...p, from_project: preferredProjectId }));
    if (!localStorage.getItem(DRAFT_PREFIX + "payment")) setPayForm((p) => ({ ...p, project: preferredProjectId }));
    if (!localStorage.getItem(DRAFT_PREFIX + "payroll")) setPrForm((p) => ({ ...p, project: preferredProjectId }));
    if (!localStorage.getItem(DRAFT_PREFIX + "housing")) setHouseForm((p) => ({ ...p, project: preferredProjectId }));
    if (!localStorage.getItem(DRAFT_PREFIX + "revenue")) setRevForm((p) => ({ ...p, project: preferredProjectId }));
  }, [preferredProjectId]);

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
  const updateHousing = (patch: Partial<typeof houseForm>) => {
    setHouseForm((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(DRAFT_PREFIX + "housing", JSON.stringify(next));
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
    if (tab === "housing") setHouseForm(defaultHousing);
    if (tab === "revenue") setRevForm(defaultRevenue);
  };

  const selectedHouseTotalUzs = useMemo(() => {
    const price = Number(houseForm.agreed_price || 0);
    const rate = houseForm.currency === "USD" ? Number(houseForm.exchange_rate || 1) : 1;
    return Math.round(price * rate * 100) / 100;
  }, [houseForm.agreed_price, houseForm.currency, houseForm.exchange_rate]);

  const selectedHouseForPayment = useMemo(
    () => houseList.find((h) => String(h.id) === houseForm.house_purchase),
    [houseList, houseForm.house_purchase]
  );

  const projectHousesForAllowance = useMemo(
    () =>
      houseForm.project
        ? houseList.filter((h) => String(h.project) === houseForm.project)
        : houseList,
    [houseList, houseForm.project]
  );

  const selectedIncomeMaterial = useMemo(
    () => matList.find((m) => String(m.id) === incForm.material),
    [matList, incForm.material]
  );

  const selectedIncomeTotalUzs = useMemo(() => {
    const qty = Number(incForm.quantity || 0);
    const price = Number(incForm.unit_price || 0);
    const rate = incForm.currency === "USD" ? Number(incForm.exchange_rate || 1) : 1;
    return Math.round(qty * price * rate * 100) / 100;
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
          secondary_quantity: selectedIncomeMaterial?.secondary_unit && incForm.secondary_quantity ? incForm.secondary_quantity : null,
          size_spec: selectedIncomeMaterial?.category_code === "PLITA" ? incForm.size_spec : "",
          unit_price: incForm.unit_price,
          currency: incForm.currency,
          exchange_rate: incForm.currency === "USD" ? incForm.exchange_rate : "1.00",
          paid_amount_uzs: incForm.paid_amount_uzs || "0.00",
          payment_method: incForm.payment_method,
          invoice_number: incForm.invoice_number,
          date: incForm.date,
          notes: incForm.notes,
        });
        addToast("success", "Mahsulot kirimi saqlandi!");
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
        addToast("success", "Mahsulot sarfi saqlandi!");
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
        addToast("success", "Material obyektlararo ko'chirildi!");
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
        addToast("success", "To'lov saqlandi!");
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
          addToast("success", "Ishchilar haqi saqlandi!");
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
          addToast("success", "Qo'shimcha xarajat saqlandi!");
        }
      } else if (tab === "housing") {
        if (houseForm.subType === "house_purchase") {
          await apiClient.post("/finance/house-purchases/", {
            project: Number(houseForm.project),
            owner_name: houseForm.owner_name,
            owner_phone: houseForm.owner_phone,
            house_address: houseForm.house_address,
            cadastral_number: houseForm.cadastral_number,
            agreed_price: houseForm.agreed_price,
            currency: houseForm.currency,
            exchange_rate: houseForm.currency === "USD" ? houseForm.exchange_rate : "1.00",
            paid_amount_uzs: houseForm.paid_amount_uzs || "0.00",
            payment_method: houseForm.payment_method,
            date: houseForm.date,
            notes: houseForm.notes,
          });
          addToast("success", "Sotib olingan uy kelishuvi saqlandi!");
        } else if (houseForm.subType === "house_payment") {
          await apiClient.post("/finance/house-purchase-payments/", {
            house_purchase: Number(houseForm.house_purchase),
            amount: houseForm.amount,
            currency: houseForm.currency,
            exchange_rate: houseForm.currency === "USD" ? houseForm.exchange_rate : "1.00",
            payment_method: houseForm.payment_method,
            date: houseForm.date,
            notes: houseForm.notes,
          });
          addToast("success", "Sotib olingan uyga to'lov saqlandi!");
        } else {
          await apiClient.post("/finance/apartment-allowances/", {
            project: Number(houseForm.project),
            house_purchase: houseForm.house_purchase ? Number(houseForm.house_purchase) : null,
            recipient_name: houseForm.recipient_name,
            recipient_phone: houseForm.recipient_phone,
            period_month: houseForm.period_month,
            amount: houseForm.amount,
            currency: houseForm.currency,
            exchange_rate: houseForm.currency === "USD" ? houseForm.exchange_rate : "1.00",
            payment_method: houseForm.payment_method,
            date: houseForm.date,
            notes: houseForm.notes,
          });
          addToast("success", "Kvartira puli to'lovi saqlandi!");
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
        addToast("success", "Pul yig'imi saqlandi!");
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
  const showPlitaSize = selectedIncomeMaterial?.category_code === "PLITA";
  const showSecondaryQty = Boolean(selectedIncomeMaterial?.secondary_unit);

  return (
    <div className="space-y-3 max-w-4xl">
      {/* Header */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900">Tezkor Kirim / Chiqim</h1>
          <p className="text-[11.5px] text-slate-600">
            Kiritilgan qiymatlar avtomatik qoralama sifatida saqlanadi.
          </p>
        </div>
        <button type="button" onClick={clearCurrentDraft} className="excel-btn-secondary text-[12px]">
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Tozalash</span>
        </button>
      </div>

      {/* Compact Tabs */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Kiritish turlari">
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
            className={tab === key ? "excel-btn-primary" : "excel-btn-secondary"}
          >
            {label}
          </button>
        ))}
      </div>

      {restoredNotice && (
        <div className="rounded-[5px] border border-amber-500 bg-amber-50 text-amber-900 px-3 py-2 text-[12px] flex items-center justify-between">
          <span>
            <strong>Tugallanmagan qoralama tiklandi</strong>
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

      {/* Main Form Card */}
      <form onSubmit={handleSubmit} className="surface-card p-4 space-y-4">
        {tab === "income" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label htmlFor="inc-project" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Loyiha *
                </label>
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
                <label htmlFor="inc-material" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Material *
                </label>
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
                    <option key={m.id} value={m.id}>
                      [{m.category_name}] {m.name} ({m.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inc-supplier" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Yetkazib beruvchi *
                </label>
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
                <label htmlFor="inc-quantity" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Miqdor {selectedIncomeMaterial ? `(${selectedIncomeMaterial.unit})` : ""} *
                </label>
                <NumericInput
                  id="inc-quantity"
                  name="quantity"
                  mode="quantity"
                  min={0.01}
                  required
                  value={incForm.quantity}
                  onValueChange={(v) => updateIncome({ quantity: v })}
                  className="excel-input w-full text-right tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="inc-unit-price" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Birlik narxi *
                </label>
                <div className="flex gap-1.5">
                  <NumericInput
                    id="inc-unit-price"
                    name="unit_price"
                    mode="currency"
                    min={0}
                    required
                    value={incForm.unit_price}
                    onValueChange={(v) => updateIncome({ unit_price: v })}
                    className="excel-input flex-1 text-right tabular-nums min-w-0"
                  />
                  <select
                    id="inc-currency"
                    name="currency"
                    aria-label="Valyuta"
                    value={incForm.currency}
                    onChange={(e) => updateIncome({ currency: e.target.value as Currency })}
                    className="excel-input w-20"
                  >
                    <option value="UZS">UZS</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
              </div>
              <div>
                <span className="block text-[12px] font-semibold text-slate-700 mb-1">Jami summa (UZS)</span>
                <div className="excel-input bg-[#F1F5F9] text-right font-bold tabular-nums">
                  {formatMoney(selectedIncomeTotalUzs)} so&apos;m
                </div>
              </div>

              {incForm.currency === "USD" && (
                <div>
                  <label htmlFor="inc-exchange-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    USD kursi *
                  </label>
                  <NumericInput
                    id="inc-exchange-rate"
                    name="exchange_rate"
                    mode="rate"
                    min={1}
                    required
                    value={incForm.exchange_rate}
                    onValueChange={(v) => updateIncome({ exchange_rate: v })}
                    className="excel-input w-full text-right tabular-nums"
                  />
                </div>
              )}

              {showSecondaryQty && (
                <div>
                  <label htmlFor="inc-sec-quantity" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Qo&apos;shimcha miqdor ({selectedIncomeMaterial?.secondary_unit})
                  </label>
                  <NumericInput
                    id="inc-sec-quantity"
                    name="secondary_quantity"
                    mode="quantity"
                    min={0}
                    value={incForm.secondary_quantity}
                    onValueChange={(v) => updateIncome({ secondary_quantity: v })}
                    className="excel-input w-full text-right tabular-nums"
                  />
                </div>
              )}

              {showPlitaSize && (
                <div>
                  <label htmlFor="inc-size-spec" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Plita razmeri (masalan 600x120)
                  </label>
                  <input
                    id="inc-size-spec"
                    name="size_spec"
                    type="text"
                    value={incForm.size_spec}
                    onChange={(e) => updateIncome({ size_spec: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="inc-paid" className="text-[12px] font-semibold text-slate-700">
                    Hozir to&apos;landi (UZS)
                  </label>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => updateIncome({ paid_amount_uzs: String(selectedIncomeTotalUzs) })}
                      className="text-[11px] font-semibold text-[#107C41] hover:underline"
                    >
                      To&apos;liq
                    </button>
                    <span className="text-slate-400 text-[11px]">|</span>
                    <button
                      type="button"
                      onClick={() => updateIncome({ paid_amount_uzs: "0" })}
                      className="text-[11px] text-slate-600 hover:underline"
                    >
                      Qarzga
                    </button>
                  </div>
                </div>
                <NumericInput
                  id="inc-paid"
                  name="paid_amount_uzs"
                  mode="currency"
                  min={0}
                  value={incForm.paid_amount_uzs}
                  onValueChange={(v) => updateIncome({ paid_amount_uzs: v })}
                  className="excel-input w-full text-right tabular-nums"
                />
              </div>

              <PaymentMethodToggle
                label="To'lov usuli"
                value={incForm.payment_method}
                onChange={(m) => updateIncome({ payment_method: m })}
              />

              <div>
                <label htmlFor="inc-date" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Sana *
                </label>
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
                <label htmlFor="inc-invoice" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Nakladnoy № (ixtiyoriy)
                </label>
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
                <label htmlFor="inc-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Izoh (ixtiyoriy)
                </label>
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
          </div>
        )}

        {tab === "expense" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="exp-project" className="block text-[12px] font-semibold text-slate-700 mb-1">Loyiha *</label>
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
              <label htmlFor="exp-material" className="block text-[12px] font-semibold text-slate-700 mb-1">Material *</label>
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
              <span className="block text-[12px] font-semibold text-slate-700 mb-1">Ombordagi qoldiq</span>
              <div className="excel-input bg-[#F1F5F9] font-bold tabular-nums text-[#107C41]">
                {expenseStock
                  ? `${formatQty(expenseStock.quantity_remaining)} ${expenseStock.material_unit}`
                  : "0"}
              </div>
            </div>

            <div>
              <label htmlFor="exp-quantity" className="block text-[12px] font-semibold text-slate-700 mb-1">Sarflangan miqdor *</label>
              <NumericInput
                id="exp-quantity"
                name="exp_quantity"
                mode="quantity"
                min={0.01}
                required
                value={expForm.quantity}
                onValueChange={(v) => updateExpense({ quantity: v })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="exp-block" className="block text-[12px] font-semibold text-slate-700 mb-1">Blok / Qavat</label>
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
              <label htmlFor="exp-date" className="block text-[12px] font-semibold text-slate-700 mb-1">Sana *</label>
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
              <label htmlFor="exp-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">Izoh</label>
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
              <label htmlFor="tr-from" className="block text-[12px] font-semibold text-slate-700 mb-1">Qaysi obyektdan *</label>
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
              <label htmlFor="tr-to" className="block text-[12px] font-semibold text-slate-700 mb-1">Qaysi obyektga *</label>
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
              <label htmlFor="tr-material" className="block text-[12px] font-semibold text-slate-700 mb-1">Material *</label>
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
              <span className="block text-[12px] font-semibold text-slate-700 mb-1">Manba ombor qoldig&apos;i</span>
              <div className="excel-input bg-[#F1F5F9] font-bold tabular-nums text-[#107C41]">
                {transferStock
                  ? `${formatQty(transferStock.quantity_remaining)} ${transferStock.material_unit}`
                  : "0"}
              </div>
            </div>
            <div>
              <label htmlFor="tr-quantity" className="block text-[12px] font-semibold text-slate-700 mb-1">Miqdor *</label>
              <NumericInput
                id="tr-quantity"
                name="tr_quantity"
                mode="quantity"
                min={0.01}
                required
                value={trForm.quantity}
                onValueChange={(v) => updateTransfer({ quantity: v })}
                className="excel-input w-full text-right tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="tr-date" className="block text-[12px] font-semibold text-slate-700 mb-1">Sana *</label>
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
              <label htmlFor="tr-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">Izoh</label>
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
              <label htmlFor="pay-project" className="block text-[12px] font-semibold text-slate-700 mb-1">Loyiha *</label>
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
              <label htmlFor="pay-supplier" className="block text-[12px] font-semibold text-slate-700 mb-1">Yetkazib beruvchi *</label>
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
              <label htmlFor="pay-category" className="block text-[12px] font-semibold text-slate-700 mb-1">Kategoriya *</label>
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
              <label htmlFor="pay-amount" className="block text-[12px] font-semibold text-slate-700 mb-1">To&apos;lov summasi *</label>
              <div className="flex gap-1.5">
                <NumericInput
                  id="pay-amount"
                  name="pay_amount"
                  mode="currency"
                  min={0.01}
                  required
                  value={payForm.amount}
                  onValueChange={(v) => updatePayment({ amount: v })}
                  className="excel-input flex-1 text-right tabular-nums min-w-0"
                />
                <select
                  id="pay-currency"
                  name="pay_currency"
                  aria-label="Valyuta"
                  value={payForm.currency}
                  onChange={(e) => updatePayment({ currency: e.target.value as Currency })}
                  className="excel-input w-20"
                >
                  <option value="UZS">UZS</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            {payForm.currency === "USD" && (
              <div>
                <label htmlFor="pay-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">USD kursi *</label>
                <NumericInput
                  id="pay-rate"
                  name="pay_exchange_rate"
                  mode="rate"
                  min={1}
                  required
                  value={payForm.exchange_rate}
                  onValueChange={(v) => updatePayment({ exchange_rate: v })}
                  className="excel-input w-full text-right tabular-nums"
                />
              </div>
            )}

            <PaymentMethodToggle
              label="To'lov usuli *"
              value={payForm.payment_method}
              onChange={(m) => updatePayment({ payment_method: m })}
            />

            <div>
              <label htmlFor="pay-date" className="block text-[12px] font-semibold text-slate-700 mb-1">Sana *</label>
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
              <label htmlFor="pay-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">Izoh</label>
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
            <div className="flex gap-2 border-b border-[#E2E8F0] pb-2.5" role="tablist" aria-label="Ishchi haqi yoki xarajat">
              <button
                type="button"
                role="tab"
                aria-selected={prForm.mode === "payroll"}
                onClick={() => updatePayroll({ mode: "payroll" })}
                className={prForm.mode === "payroll" ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                Ishchilar haqi
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={prForm.mode === "extra"}
                onClick={() => updatePayroll({ mode: "extra" })}
                className={prForm.mode === "extra" ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                Qo&apos;shimcha xarajat
              </button>
            </div>

            {prForm.mode === "payroll" ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="pr-project" className="block text-[12px] font-semibold text-slate-700 mb-1">Loyiha *</label>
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
                  <label htmlFor="pr-worker" className="block text-[12px] font-semibold text-slate-700 mb-1">Ishchi / Brigada *</label>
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
                  <label htmlFor="pr-work" className="block text-[12px] font-semibold text-slate-700 mb-1">Bajarilgan ish</label>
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
                  <label htmlFor="pr-accrued" className="block text-[12px] font-semibold text-slate-700 mb-1">Hisoblangan (UZS)</label>
                  <NumericInput
                    id="pr-accrued"
                    name="accrued_amount_uzs"
                    mode="currency"
                    min={0}
                    value={prForm.accrued_amount_uzs}
                    onValueChange={(v) => updatePayroll({ accrued_amount_uzs: v })}
                    className="excel-input w-full text-right tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="pr-paid" className="block text-[12px] font-semibold text-slate-700 mb-1">Berilgan pul (UZS)</label>
                  <NumericInput
                    id="pr-paid"
                    name="paid_amount_uzs"
                    mode="currency"
                    min={0}
                    value={prForm.paid_amount_uzs}
                    onValueChange={(v) => updatePayroll({ paid_amount_uzs: v })}
                    className="excel-input w-full text-right tabular-nums"
                  />
                </div>
                <PaymentMethodToggle
                  label="To'lov usuli"
                  value={prForm.payment_method}
                  onChange={(m) => updatePayroll({ payment_method: m })}
                />
                <div>
                  <label htmlFor="pr-date" className="block text-[12px] font-semibold text-slate-700 mb-1">Sana *</label>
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
                  <label htmlFor="pr-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">Izoh</label>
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
                  <label htmlFor="ext-project" className="block text-[12px] font-semibold text-slate-700 mb-1">Loyiha *</label>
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
                  <label htmlFor="ext-category" className="block text-[12px] font-semibold text-slate-700 mb-1">Xarajat turi *</label>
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
                  <label htmlFor="ext-title" className="block text-[12px] font-semibold text-slate-700 mb-1">Xarajat nomi *</label>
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
                  <label htmlFor="ext-amount" className="block text-[12px] font-semibold text-slate-700 mb-1">Summa *</label>
                  <div className="flex gap-1.5">
                    <NumericInput
                      id="ext-amount"
                      name="ext_amount"
                      mode="currency"
                      min={0.01}
                      required
                      value={prForm.amount}
                      onValueChange={(v) => updatePayroll({ amount: v })}
                      className="excel-input flex-1 text-right tabular-nums min-w-0"
                    />
                    <select
                      id="ext-currency"
                      name="ext_currency"
                      aria-label="Valyuta"
                      value={prForm.currency}
                      onChange={(e) => updatePayroll({ currency: e.target.value as Currency })}
                      className="excel-input w-20"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>
                {prForm.currency === "USD" && (
                  <div>
                    <label htmlFor="ext-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">USD kursi *</label>
                    <NumericInput
                      id="ext-rate"
                      name="ext_exchange_rate"
                      mode="rate"
                      min={1}
                      required
                      value={prForm.exchange_rate}
                      onValueChange={(v) => updatePayroll({ exchange_rate: v })}
                      className="excel-input w-full text-right tabular-nums"
                    />
                  </div>
                )}
                <PaymentMethodToggle
                  label="To'lov usuli"
                  value={prForm.payment_method}
                  onChange={(m) => updatePayroll({ payment_method: m })}
                />
                <div>
                  <label htmlFor="ext-date" className="block text-[12px] font-semibold text-slate-700 mb-1">Sana *</label>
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
                  <label htmlFor="ext-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">Izoh</label>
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
              <label htmlFor="rev-project" className="block text-[12px] font-semibold text-slate-700 mb-1">Loyiha *</label>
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
              <label htmlFor="rev-source" className="block text-[12px] font-semibold text-slate-700 mb-1">Tushum manbai *</label>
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
              <label htmlFor="rev-payer" className="block text-[12px] font-semibold text-slate-700 mb-1">To&apos;lovchi *</label>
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
              <label htmlFor="rev-apt" className="block text-[12px] font-semibold text-slate-700 mb-1">Kvartira / Shartnoma</label>
              <input
                id="rev-apt"
                name="apartment_info"
                type="text"
                value={revForm.apartment_info}
                onChange={(e) => updateRevenue({ apartment_info: e.target.value })}
                placeholder="B-blok, 7-qavat, 38-kv"
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="rev-amount" className="block text-[12px] font-semibold text-slate-700 mb-1">Summa *</label>
              <div className="flex gap-1.5">
                <NumericInput
                  id="rev-amount"
                  name="rev_amount"
                  mode="currency"
                  min={0.01}
                  required
                  value={revForm.amount}
                  onValueChange={(v) => updateRevenue({ amount: v })}
                  className="excel-input flex-1 text-right tabular-nums min-w-0"
                />
                <select
                  id="rev-currency"
                  name="rev_currency"
                  aria-label="Valyuta"
                  value={revForm.currency}
                  onChange={(e) => updateRevenue({ currency: e.target.value as Currency })}
                  className="excel-input w-20"
                >
                  <option value="UZS">UZS</option>
                  <option value="USD">USD</option>
                </select>
              </div>
            </div>

            {revForm.currency === "USD" && (
              <div>
                <label htmlFor="rev-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">USD kursi *</label>
                <NumericInput
                  id="rev-rate"
                  name="rev_exchange_rate"
                  mode="rate"
                  min={1}
                  required
                  value={revForm.exchange_rate}
                  onValueChange={(v) => updateRevenue({ exchange_rate: v })}
                  className="excel-input w-full text-right tabular-nums"
                />
              </div>
            )}

            <PaymentMethodToggle
              label="Kassa / Shot *"
              value={revForm.payment_method}
              onChange={(m) => updateRevenue({ payment_method: m })}
            />

            <div>
              <label htmlFor="rev-date" className="block text-[12px] font-semibold text-slate-700 mb-1">Sana *</label>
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
            <div className="md:col-span-2">
              <label htmlFor="rev-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">Izoh</label>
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

        {tab === "housing" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Uylar va ijara kiritish turi">
              <button
                type="button"
                role="radio"
                aria-checked={houseForm.subType === "house_purchase"}
                onClick={() => updateHousing({ subType: "house_purchase" })}
                className={houseForm.subType === "house_purchase" ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                Sotib olingan uy
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={houseForm.subType === "house_payment"}
                onClick={() => updateHousing({ subType: "house_payment" })}
                className={houseForm.subType === "house_payment" ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                Uyga bo&apos;lib to&apos;lash
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={houseForm.subType === "allowance"}
                onClick={() => updateHousing({ subType: "allowance" })}
                className={houseForm.subType === "allowance" ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                Kvartira puli (ijara)
              </button>
            </div>

            {houseForm.subType === "house_purchase" && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="hp-project" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Loyiha *
                    </label>
                    <select
                      id="hp-project"
                      name="hp_project"
                      required
                      value={houseForm.project}
                      onChange={(e) => updateHousing({ project: e.target.value })}
                      className="excel-input w-full"
                    >
                      <option value="">Tanlang...</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="hp-owner" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Uy egasi (F.I.Sh) *
                    </label>
                    <input
                      id="hp-owner"
                      name="hp_owner_name"
                      type="text"
                      required
                      value={houseForm.owner_name}
                      onChange={(e) => updateHousing({ owner_name: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="hp-phone" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Telefon raqami
                    </label>
                    <NumericInput
                      id="hp-phone"
                      name="hp_owner_phone"
                      mode="phone"
                      placeholder="+998 90 123 45 67"
                      value={houseForm.owner_phone}
                      onValueChange={(v) => updateHousing({ owner_phone: v })}
                      className="excel-input w-full tabular-nums"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="hp-address" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Uy manzili / Hovli raqami *
                    </label>
                    <input
                      id="hp-address"
                      name="hp_address"
                      type="text"
                      required
                      placeholder="Masalan: Chilonzor 19-kvartal, 14-hovli"
                      value={houseForm.house_address}
                      onChange={(e) => updateHousing({ house_address: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="hp-cadastre" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Kadastr / Shartnoma №
                    </label>
                    <input
                      id="hp-cadastre"
                      name="hp_cadastre"
                      type="text"
                      value={houseForm.cadastral_number}
                      onChange={(e) => updateHousing({ cadastral_number: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="hp-price" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Kelishilgan narx *
                    </label>
                    <div className="flex gap-1.5">
                      <NumericInput
                        id="hp-price"
                        name="hp_agreed_price"
                        mode="currency"
                        min={0.01}
                        required
                        value={houseForm.agreed_price}
                        onValueChange={(v) => updateHousing({ agreed_price: v })}
                        className="excel-input flex-1 text-right tabular-nums min-w-0"
                      />
                      <select
                        id="hp-currency"
                        name="hp_currency"
                        aria-label="Valyuta"
                        value={houseForm.currency}
                        onChange={(e) => updateHousing({ currency: e.target.value as Currency })}
                        className="excel-input w-20"
                      >
                        <option value="UZS">UZS</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                  </div>
                  {houseForm.currency === "USD" && (
                    <div>
                      <label htmlFor="hp-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">
                        USD kursi *
                      </label>
                      <NumericInput
                        id="hp-rate"
                        name="hp_exchange_rate"
                        mode="rate"
                        min={1}
                        required
                        value={houseForm.exchange_rate}
                        onValueChange={(v) => updateHousing({ exchange_rate: v })}
                        className="excel-input w-full text-right tabular-nums"
                      />
                    </div>
                  )}
                  <div>
                    <span className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Jami kelishuv (UZS)
                    </span>
                    <div className="excel-input bg-[#F1F5F9] text-right font-bold tabular-nums">
                      {formatMoney(selectedHouseTotalUzs)} so&apos;m
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="hp-paid" className="text-[12px] font-semibold text-slate-700">
                        Hozir to&apos;landi (UZS)
                      </label>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => updateHousing({ paid_amount_uzs: String(selectedHouseTotalUzs) })}
                          className="text-[11px] font-semibold text-[#107C41] hover:underline"
                        >
                          To&apos;liq
                        </button>
                        <span className="text-slate-400 text-[11px]">|</span>
                        <button
                          type="button"
                          onClick={() => updateHousing({ paid_amount_uzs: "0" })}
                          className="text-[11px] text-slate-600 hover:underline"
                        >
                          Qarzga
                        </button>
                      </div>
                    </div>
                    <NumericInput
                      id="hp-paid"
                      name="hp_paid_amount_uzs"
                      mode="currency"
                      min={0}
                      value={houseForm.paid_amount_uzs}
                      onValueChange={(v) => updateHousing({ paid_amount_uzs: v })}
                      className="excel-input w-full text-right tabular-nums"
                    />
                  </div>
                  <PaymentMethodToggle
                    label="To'lov usuli"
                    value={houseForm.payment_method}
                    onChange={(m) => updateHousing({ payment_method: m })}
                  />
                  <div>
                    <label htmlFor="hp-date" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Sana *
                    </label>
                    <input
                      id="hp-date"
                      name="hp_date"
                      type="date"
                      required
                      value={houseForm.date}
                      onChange={(e) => updateHousing({ date: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label htmlFor="hp-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      Izoh
                    </label>
                    <input
                      id="hp-notes"
                      name="hp_notes"
                      type="text"
                      value={houseForm.notes}
                      onChange={(e) => updateHousing({ notes: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                </div>
              </div>
            )}

            {houseForm.subType === "house_payment" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label htmlFor="hpp-house" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Sotib olingan uy *
                  </label>
                  <select
                    id="hpp-house"
                    name="hpp_house_purchase"
                    required
                    value={houseForm.house_purchase}
                    onChange={(e) => updateHousing({ house_purchase: e.target.value })}
                    className="excel-input w-full"
                  >
                    <option value="">Uyni tanlang...</option>
                    {houseList.map((h) => (
                      <option key={h.id} value={h.id}>
                        [{h.project_name}] {h.owner_name} — {h.house_address} (Qarz: {formatMoney(h.debt_uzs)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Qoldiq qarz (UZS)
                  </span>
                  <div className="excel-input bg-[#F1F5F9] text-right font-bold tabular-nums text-[#B91C1C]">
                    {selectedHouseForPayment ? `${formatMoney(selectedHouseForPayment.debt_uzs)} so'm` : "0 so'm"}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="hpp-amount" className="text-[12px] font-semibold text-slate-700">
                      To&apos;lov summasi *
                    </label>
                    {selectedHouseForPayment && Number(selectedHouseForPayment.debt_uzs) > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateHousing({
                            currency: "UZS",
                            amount: String(Number(selectedHouseForPayment.debt_uzs)),
                          })
                        }
                        className="text-[11px] font-semibold text-[#107C41] hover:underline"
                      >
                        Qoldiqni to&apos;lash
                      </button>
                    )}
                  </div>
                  <div className="flex gap-1.5">
                    <NumericInput
                      id="hpp-amount"
                      name="hpp_amount"
                      mode="currency"
                      min={0.01}
                      required
                      value={houseForm.amount}
                      onValueChange={(v) => updateHousing({ amount: v })}
                      className="excel-input flex-1 text-right tabular-nums min-w-0"
                    />
                    <select
                      id="hpp-currency"
                      name="hpp_currency"
                      aria-label="Valyuta"
                      value={houseForm.currency}
                      onChange={(e) => updateHousing({ currency: e.target.value as Currency })}
                      className="excel-input w-20"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>
                {houseForm.currency === "USD" && (
                  <div>
                    <label htmlFor="hpp-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      USD kursi *
                    </label>
                    <NumericInput
                      id="hpp-rate"
                      name="hpp_exchange_rate"
                      mode="rate"
                      min={1}
                      required
                      value={houseForm.exchange_rate}
                      onValueChange={(v) => updateHousing({ exchange_rate: v })}
                      className="excel-input w-full text-right tabular-nums"
                    />
                  </div>
                )}
                <PaymentMethodToggle
                  label="To'lov usuli *"
                  value={houseForm.payment_method}
                  onChange={(m) => updateHousing({ payment_method: m })}
                />
                <div>
                  <label htmlFor="hpp-date" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Sana *
                  </label>
                  <input
                    id="hpp-date"
                    name="hpp_date"
                    type="date"
                    required
                    value={houseForm.date}
                    onChange={(e) => updateHousing({ date: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div className="md:col-span-3">
                  <label htmlFor="hpp-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Izoh
                  </label>
                  <input
                    id="hpp-notes"
                    name="hpp_notes"
                    type="text"
                    value={houseForm.notes}
                    onChange={(e) => updateHousing({ notes: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              </div>
            )}

            {houseForm.subType === "allowance" && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="aa-project" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Loyiha *
                  </label>
                  <select
                    id="aa-project"
                    name="aa_project"
                    required
                    value={houseForm.project}
                    onChange={(e) => updateHousing({ project: e.target.value, house_purchase: "" })}
                    className="excel-input w-full"
                  >
                    <option value="">Tanlang...</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="aa-house" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Bog&apos;langan uy (ixtiyoriy — tanlansa ism/tel to&apos;ldiriladi)
                  </label>
                  <select
                    id="aa-house"
                    name="aa_house_purchase"
                    value={houseForm.house_purchase}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = houseList.find((h) => String(h.id) === val);
                      updateHousing({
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
                    className="excel-input w-full"
                  >
                    <option value="">Bog&apos;lanmagan (alohida kishi)</option>
                    {projectHousesForAllowance.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.owner_name} — {h.house_address}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="aa-recipient" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Oluvchi (F.I.Sh) *
                  </label>
                  <input
                    id="aa-recipient"
                    name="aa_recipient_name"
                    type="text"
                    required
                    value={houseForm.recipient_name}
                    onChange={(e) => updateHousing({ recipient_name: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="aa-phone" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Telefon raqami
                  </label>
                  <NumericInput
                    id="aa-phone"
                    name="aa_recipient_phone"
                    mode="phone"
                    placeholder="+998 90 123 45 67"
                    value={houseForm.recipient_phone}
                    onValueChange={(v) => updateHousing({ recipient_phone: v })}
                    className="excel-input w-full tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="aa-period" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Qaysi oy uchun
                  </label>
                  <input
                    id="aa-period"
                    name="aa_period_month"
                    type="month"
                    value={houseForm.period_month}
                    onChange={(e) => updateHousing({ period_month: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="aa-amount" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Kvartira puli summasi *
                  </label>
                  <div className="flex gap-1.5">
                    <NumericInput
                      id="aa-amount"
                      name="aa_amount"
                      mode="currency"
                      min={0.01}
                      required
                      value={houseForm.amount}
                      onValueChange={(v) => updateHousing({ amount: v })}
                      className="excel-input flex-1 text-right tabular-nums min-w-0"
                    />
                    <select
                      id="aa-currency"
                      name="aa_currency"
                      aria-label="Valyuta"
                      value={houseForm.currency}
                      onChange={(e) => updateHousing({ currency: e.target.value as Currency })}
                      className="excel-input w-20"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>
                {houseForm.currency === "USD" && (
                  <div>
                    <label htmlFor="aa-rate" className="block text-[12px] font-semibold text-slate-700 mb-1">
                      USD kursi *
                    </label>
                    <NumericInput
                      id="aa-rate"
                      name="aa_exchange_rate"
                      mode="rate"
                      min={1}
                      required
                      value={houseForm.exchange_rate}
                      onValueChange={(v) => updateHousing({ exchange_rate: v })}
                      className="excel-input w-full text-right tabular-nums"
                    />
                  </div>
                )}
                <PaymentMethodToggle
                  label="To'lov usuli *"
                  value={houseForm.payment_method}
                  onChange={(m) => updateHousing({ payment_method: m })}
                />
                <div>
                  <label htmlFor="aa-date" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Berilgan sana *
                  </label>
                  <input
                    id="aa-date"
                    name="aa_date"
                    type="date"
                    required
                    value={houseForm.date}
                    onChange={(e) => updateHousing({ date: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="aa-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Izoh
                  </label>
                  <input
                    id="aa-notes"
                    name="aa_notes"
                    type="text"
                    value={houseForm.notes}
                    onChange={(e) => updateHousing({ notes: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#E2E8F0]">
          <button type="submit" disabled={saving} className="excel-btn-primary px-5 py-2">
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{saving ? "Saqlanmoqda..." : "Saqlash"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
