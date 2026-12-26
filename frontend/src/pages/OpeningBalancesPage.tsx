import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, BookOpenCheck, Download, FileText, Package, Pencil, Plus, Receipt, Search, UserCheck, Users, Wallet } from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { CatalogSelect } from "../components/CatalogSelect";
import { DatePeriodPicker } from "../components/DatePeriodPicker";
import { FormaModal, useInsertHotkey } from "../components/ListShell";
import { NumericInput } from "../components/NumericInput";
import { PaginationBar } from "../components/PaginationBar";
import { SortableTh } from "../components/SortableTh";
import { UnitQtyCell } from "../components/desk/DeskCommon";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { buildPeriod, periodFileSuffix, type PeriodValue } from "../utils/dateRange";
import { formatMoney, formatQty, paymentMethodLabel, todayISO } from "../utils/format";
import type {
  Brigade,
  ConstructionProject,
  Currency,
  DashboardResponse,
  DebtorPayment,
  DebtorResponse,
  FinanceTotalCard,
  Material,
  MaterialCategory,
  OpeningStock,
  OpeningSupplierDebt,
  Paginated,
  PaymentMethod,
  ProjectExpense,
  ProjectRevenue,
  Supplier,
  SystemSettings,
} from "../types";

type OpeningTab = "stock" | "cash" | "expenses" | "debtors" | "creditors";

export function OpeningBalancesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const isSuperAdmin = user?.role === "SUPERADMIN";
  const [editingStockId, setEditingStockId] = useState<number | null>(null);
  const [editingCashId, setEditingCashId] = useState<number | null>(null);
  const [editingExpId, setEditingExpId] = useState<number | null>(null);
  const [editingDebtorId, setEditingDebtorId] = useState<number | null>(null);
  const [editingSupDebtId, setEditingSupDebtId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState<null | OpeningTab>(null);

  const rawTab = searchParams.get("tab") as OpeningTab | null;
  const tab: OpeningTab =
    rawTab && ["stock", "cash", "expenses", "debtors", "creditors"].includes(rawTab) ? rawTab : "stock";
  const setTab = (next: OpeningTab) => setSearchParams({ tab: next });

  const [err, setErr] = useState("");
  const [cancelTarget, setCancelTarget] = useState<{ endpoint: string; label: string } | null>(null);
  const [cancelErr, setCancelErr] = useState("");
  const [payDebtorTarget, setPayDebtorTarget] = useState<{ id: number; name: string; remaining: number } | null>(null);

  const [pageState, setPageState] = useState({ tab, project: selectedProjectId, page: 1 });
  const page = pageState.tab === tab && pageState.project === selectedProjectId ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ tab, project: selectedProjectId, page: next });

  const [debtorSearch, setDebtorSearch] = useState("");
  const [debtorPeriod, setDebtorPeriod] = useState<PeriodValue>(() => buildPeriod("all"));
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [debtorOrder, setDebtorOrder] = useState("");

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
  });
  const { data: materials } = useQuery<Material[]>({
    queryKey: ["materials"],
    queryFn: async () => (await apiClient.get("/warehouse/materials/")).data,
  });
  const { data: suppliersData } = useQuery<Paginated<Supplier>>({
    queryKey: ["suppliers"],
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/", { params: { page_size: 500 } })).data,
  });
  const { data: categories } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
  });
  const { data: sysSettings } = useQuery<SystemSettings>({
    queryKey: ["system-settings"],
    queryFn: async () => (await apiClient.get("/auth/settings/")).data,
  });

  const projects = projectsData?.results ?? [];
  const matList = materials ?? [];
  const suppliers = suppliersData?.results ?? [];
  const catList = categories ?? [];
  const defaultProj = selectedProjectId ? String(selectedProjectId) : projects[0] ? String(projects[0].id) : "";
  const defaultRate = sysSettings?.default_usd_rate
    ? String(Math.round(Number(sysSettings.default_usd_rate)))
    : "12850";

  // 1. Opening Stock Form State (single-row edit + all-materials bulk create)
  const [stockForm, setStockForm] = useState({
    project: defaultProj,
    material: "",
    input_unit: "",
    quantity: "",
    unit_price_uzs: "0",
    date: todayISO(),
    notes: "Daftardagi boshlang'ich ombor qoldig'i",
  });
  const [bulkStockHeader, setBulkStockHeader] = useState({
    project: defaultProj,
    date: todayISO(),
    notes: "Daftardagi boshlang'ich ombor qoldig'i",
  });
  const [bulkStockEntries, setBulkStockEntries] = useState<
    Record<number, { quantity: string; input_unit: string; unit_price_uzs: string }>
  >({});
  const [bulkStockCat, setBulkStockCat] = useState("");
  const [bulkStockSearch, setBulkStockSearch] = useState("");

  // 2. Opening Cash Form State (ProjectRevenue OPENING_BALANCE)
  const [cashForm, setCashForm] = useState({
    project: defaultProj,
    payment_method: "CASH" as PaymentMethod,
    currency: "UZS" as Currency,
    exchange_rate: defaultRate,
    amount: "",
    date: todayISO(),
    notes: "Daftardagi boshlang'ich kassa qoldig'i",
  });

  // 2b. Opening Expenses Form State (ProjectExpense OPENING_EXPENSE)
  const [openExpForm, setOpenExpForm] = useState({
    project: defaultProj,
    payment_method: "CASH" as PaymentMethod,
    currency: "UZS" as Currency,
    exchange_rate: defaultRate,
    amount: "",
    title: "Boshlang'ich xarajatlar ostatkasi",
    date: todayISO(),
    notes: "",
  });

  // 3. Debtor & Debtor Payment Form States
  const [debtorForm, setDebtorForm] = useState({
    project: defaultProj,
    debtor_name: "",
    phone: "",
    reason: "",
    currency: "UZS" as Currency,
    exchange_rate: defaultRate,
    total_debt: "",
    date: todayISO(),
    notes: "",
  });
  const [debtPayForm, setDebtPayForm] = useState({
    amount: "",
    currency: "UZS" as Currency,
    exchange_rate: defaultRate,
    payment_method: "CASH" as PaymentMethod,
    date: todayISO(),
    notes: "",
  });

  // 4. Creditors Form States (Supplier debt w/o stock + Worker old payroll debt)
  const [supDebtForm, setSupDebtForm] = useState({
    project: defaultProj,
    supplier: "",
    category: "",
    currency: "UZS" as Currency,
    exchange_rate: defaultRate,
    amount: "",
    date: todayISO(),
    notes: "Daftardagi eski qarz",
  });
  const [workerDebtForm, setWorkerDebtForm] = useState({
    project: defaultProj,
    brigade: "",
    worker_or_brigade_name: "",
    work_description: "Daftardagi eski ish haqi qarzi",
    accrued_amount_uzs: "",
    date: todayISO(),
    notes: "",
  });

  const workerBrigadeProj = workerDebtForm.project || defaultProj;
  const { data: brigades = [] } = useQuery<Brigade[]>({
    queryKey: ["brigades", workerBrigadeProj || null],
    queryFn: async () =>
      (await apiClient.get("/finance/brigades/", { params: { project: workerBrigadeProj } })).data,
    enabled: Boolean(workerBrigadeProj),
  });

  const resetCashForm = () => {
    setEditingCashId(null);
    setCashForm({
      project: defaultProj,
      payment_method: "CASH",
      currency: "UZS",
      exchange_rate: defaultRate,
      amount: "",
      date: todayISO(),
      notes: "Daftardagi boshlang'ich kassa qoldig'i",
    });
  };
  const resetOpenExpForm = () => {
    setEditingExpId(null);
    setOpenExpForm({
      project: defaultProj,
      payment_method: "CASH",
      currency: "UZS",
      exchange_rate: defaultRate,
      amount: "",
      title: "Boshlang'ich xarajatlar ostatkasi",
      date: todayISO(),
      notes: "",
    });
  };
  const resetDebtorForm = () => {
    setEditingDebtorId(null);
    setDebtorForm({
      project: defaultProj,
      debtor_name: "",
      phone: "",
      reason: "",
      currency: "UZS",
      exchange_rate: defaultRate,
      total_debt: "",
      date: todayISO(),
      notes: "",
    });
  };
  const resetSupDebtForm = () => {
    setEditingSupDebtId(null);
    setSupDebtForm({
      project: defaultProj,
      supplier: "",
      category: "",
      currency: "UZS",
      exchange_rate: defaultRate,
      amount: "",
      date: todayISO(),
      notes: "Daftardagi eski qarz",
    });
  };

  useEffect(() => {
    if (formOpen !== null) return;
    setStockForm((p) => ({ ...p, project: defaultProj || p.project }));
    setBulkStockHeader((p) => ({ ...p, project: defaultProj || p.project }));
    setCashForm((p) => ({ ...p, project: defaultProj || p.project, exchange_rate: p.exchange_rate || defaultRate }));
    setOpenExpForm((p) => ({ ...p, project: defaultProj || p.project, exchange_rate: p.exchange_rate || defaultRate }));
    setDebtorForm((p) => ({ ...p, project: defaultProj || p.project, exchange_rate: p.exchange_rate || defaultRate }));
    setSupDebtForm((p) => ({ ...p, project: defaultProj || p.project, exchange_rate: p.exchange_rate || defaultRate }));
    setWorkerDebtForm((p) => ({ ...p, project: defaultProj || p.project }));
    setDebtPayForm((p) => ({ ...p, exchange_rate: p.exchange_rate || defaultRate }));
  }, [defaultProj, defaultRate, formOpen]);

  // Queries per tab
  const { data: stocksData } = useQuery<Paginated<OpeningStock>>({
    queryKey: ["opening-stocks", selectedProjectId, page],
    queryFn: async () =>
      (
        await apiClient.get("/warehouse/opening-stocks/", {
          params: { page, project: selectedProjectId || undefined, is_cancelled: false },
        })
      ).data,
    enabled: tab === "stock",
  });

  const { data: cashData } = useQuery<Paginated<ProjectRevenue>>({
    queryKey: ["opening-revenues", selectedProjectId, page],
    queryFn: async () =>
      (
        await apiClient.get("/finance/revenues/", {
          params: {
            page,
            project: selectedProjectId || undefined,
            source_type: "OPENING_BALANCE",
            is_cancelled: false,
          },
        })
      ).data,
    enabled: tab === "cash",
  });

  const { data: openExpData } = useQuery<Paginated<ProjectExpense>>({
    queryKey: ["opening-expenses", selectedProjectId, page],
    queryFn: async () =>
      (
        await apiClient.get("/finance/expenses/", {
          params: {
            page,
            project: selectedProjectId || undefined,
            category: "OPENING_EXPENSE",
            is_cancelled: false,
          },
        })
      ).data,
    enabled: tab === "expenses",
  });

  const { data: dashForExp } = useQuery<DashboardResponse>({
    queryKey: ["dashboard-opening-exp", selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get("/finance/dashboard/", {
          params: selectedProjectId ? { project: selectedProjectId } : {},
        })
      ).data,
    enabled: tab === "expenses",
  });

  const { data: debtorsData } = useQuery<DebtorResponse>({
    queryKey: ["debtors", selectedProjectId, debtorPeriod.dateFrom, debtorPeriod.dateTo, debtorSearch, onlyDebt, debtorOrder, page],
    queryFn: async () =>
      (
        await apiClient.get("/finance/debtors/", {
          params: {
            page,
            project: selectedProjectId || undefined,
            date_from: debtorPeriod.dateFrom || undefined,
            date_to: debtorPeriod.dateTo || undefined,
            search: debtorSearch.trim() || undefined,
            only_debt: onlyDebt ? true : undefined,
            ordering: debtorOrder || undefined,
            is_cancelled: false,
          },
        })
      ).data,
    enabled: tab === "debtors",
  });

  const { data: debtorPaymentsData } = useQuery<Paginated<DebtorPayment>>({
    queryKey: ["debtor-payments", selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get("/finance/debtor-payments/", {
          params: { page: 1, project: selectedProjectId || undefined, is_cancelled: false },
        })
      ).data,
    enabled: tab === "debtors",
  });

  const { data: supDebtsData } = useQuery<Paginated<OpeningSupplierDebt>>({
    queryKey: ["opening-supplier-debts", selectedProjectId, page],
    queryFn: async () =>
      (
        await apiClient.get("/finance/opening-supplier-debts/", {
          params: { page, project: selectedProjectId || undefined, is_cancelled: false },
        })
      ).data,
    enabled: tab === "creditors",
  });

  const startEditStock = (s: OpeningStock) => {
    setErr("");
    setEditingStockId(s.id);
    setStockForm({
      project: String(s.project),
      material: String(s.material),
      input_unit: s.material_unit,
      quantity: s.quantity,
      unit_price_uzs: s.unit_price_uzs || "0",
      date: s.date,
      notes: s.notes || "",
    });
    setFormOpen("stock");
  };

  const startEditCash = (c: ProjectRevenue) => {
    setEditingCashId(c.id);
    setCashForm({
      project: String(c.project),
      payment_method: c.payment_method,
      currency: c.currency,
      exchange_rate: String(Number(c.exchange_rate || defaultRate)),
      amount: c.amount,
      date: c.date,
      notes: c.notes || "",
    });
    setFormOpen("cash");
  };

  const startEditOpenExp = (x: ProjectExpense) => {
    setEditingExpId(x.id);
    setOpenExpForm({
      project: String(x.project),
      payment_method: x.payment_method,
      currency: x.currency,
      exchange_rate: String(Number(x.exchange_rate || defaultRate)),
      amount: x.amount,
      title: x.title || "Boshlang'ich xarajatlar ostatkasi",
      date: x.date,
      notes: x.notes || "",
    });
    setFormOpen("expenses");
  };

  const startEditDebtor = (d: DebtorResponse["results"][number]) => {
    setEditingDebtorId(d.id);
    setDebtorForm({
      project: String(d.project),
      debtor_name: d.debtor_name,
      phone: d.phone || "",
      reason: d.reason || "",
      total_debt: d.total_debt,
      currency: d.currency,
      exchange_rate: String(Number(d.exchange_rate || defaultRate)),
      date: d.date,
      notes: d.notes || "",
    });
    setFormOpen("debtors");
  };

  const startEditSupDebt = (s: OpeningSupplierDebt) => {
    setEditingSupDebtId(s.id);
    setSupDebtForm({
      project: String(s.project),
      supplier: String(s.supplier),
      category: String(s.category),
      amount: s.amount,
      currency: s.currency,
      exchange_rate: String(Number(s.exchange_rate || defaultRate)),
      date: s.date,
      notes: s.notes || "",
    });
    setFormOpen("creditors");
  };

  const refreshAll = () => {
    setErr("");
    queryClient.invalidateQueries();
  };

  const stockMut = useMutation({
    mutationFn: async () => {
      const mat = matList.find((m) => String(m.id) === stockForm.material);
      const isCustom = Boolean(stockForm.input_unit && mat && stockForm.input_unit !== mat.unit);
      const payload = {
        project: Number(stockForm.project),
        material: Number(stockForm.material),
        ...(isCustom
          ? { input_unit: stockForm.input_unit, input_quantity: stockForm.quantity }
          : { quantity: stockForm.quantity, input_unit: "", input_quantity: null }),
        unit_price_uzs: stockForm.unit_price_uzs || "0",
        date: stockForm.date,
        notes: stockForm.notes,
      };
      return editingStockId
        ? apiClient.patch(`/warehouse/opening-stocks/${editingStockId}/`, payload)
        : apiClient.post("/warehouse/opening-stocks/", payload);
    },
    onSuccess: () => {
      addToast("success", editingStockId ? "Boshlang'ich ombor qoldig'i yangilandi!" : "Boshlang'ich ombor qoldig'i kiritildi!");
      setEditingStockId(null);
      setFormOpen(null);
      setStockForm((p) => ({ ...p, material: "", input_unit: "", quantity: "", unit_price_uzs: "0", notes: "" }));
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const filledBulkStockItems = matList.flatMap((mat) => {
    const entry = bulkStockEntries[mat.id];
    if (!entry || !(Number(entry.quantity) > 0)) return [];
    const isCustom = Boolean(entry.input_unit && entry.input_unit !== mat.unit);
    return [
      {
        material: mat.id,
        ...(isCustom
          ? { input_unit: entry.input_unit, input_quantity: entry.quantity }
          : { quantity: entry.quantity, input_unit: "", input_quantity: null }),
        unit_price_uzs: entry.unit_price_uzs || "0",
      },
    ];
  });

  const bulkStockMut = useMutation({
    mutationFn: async () =>
      apiClient.post<{ count: number }>("/warehouse/opening-stocks/batch/", {
        project: Number(bulkStockHeader.project || defaultProj),
        date: bulkStockHeader.date,
        notes: bulkStockHeader.notes,
        items: filledBulkStockItems,
      }),
    onSuccess: (res) => {
      addToast("success", `${res.data.count} ta material uchun boshlang'ich qoldiq kiritildi!`);
      setBulkStockEntries({});
      setBulkStockCat("");
      setBulkStockSearch("");
      setFormOpen(null);
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const filteredBulkMats = matList.filter((m) => {
    if (bulkStockCat && m.category_code !== bulkStockCat) return false;
    const q = bulkStockSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.category_name.toLowerCase().includes(q) ||
      m.category_code.toLowerCase().includes(q)
    );
  });

  const cashMut = useMutation({
    mutationFn: async () => {
      const payload = {
        project: Number(cashForm.project),
        source_type: "OPENING_BALANCE",
        payer_name: cashForm.payment_method === "CASH" ? "Boshlang'ich naqd kassa" : "Boshlang'ich bank shot",
        amount: cashForm.amount,
        currency: cashForm.currency,
        exchange_rate: cashForm.currency === "USD" ? cashForm.exchange_rate : "1.00",
        payment_method: cashForm.payment_method,
        date: cashForm.date,
        notes: cashForm.notes,
      };
      return editingCashId
        ? apiClient.patch(`/finance/revenues/${editingCashId}/`, payload)
        : apiClient.post("/finance/revenues/", payload);
    },
    onSuccess: () => {
      addToast("success", editingCashId ? "Boshlang'ich kassa qoldig'i yangilandi!" : "Boshlang'ich kassa qoldig'i qo'shildi!");
      setEditingCashId(null);
      setFormOpen(null);
      setCashForm((p) => ({ ...p, amount: "", notes: "" }));
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const openExpMut = useMutation({
    mutationFn: async () => {
      const payload = {
        project: Number(openExpForm.project),
        category: "OPENING_EXPENSE",
        title: openExpForm.title.trim() || "Boshlang'ich xarajatlar ostatkasi",
        amount: openExpForm.amount,
        currency: openExpForm.currency,
        exchange_rate: openExpForm.currency === "USD" ? openExpForm.exchange_rate : "1.00",
        payment_method: openExpForm.payment_method,
        date: openExpForm.date,
        notes: openExpForm.notes,
      };
      return editingExpId
        ? apiClient.patch(`/finance/expenses/${editingExpId}/`, payload)
        : apiClient.post("/finance/expenses/", payload);
    },
    onSuccess: () => {
      addToast("success", editingExpId ? "Ostatka xarajat yangilandi!" : "Ostatka boshlang'ich xarajat kiritildi!");
      setEditingExpId(null);
      setFormOpen(null);
      setOpenExpForm((p) => ({ ...p, amount: "", notes: "" }));
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const debtorMut = useMutation({
    mutationFn: async () => {
      const payload = {
        project: Number(debtorForm.project),
        debtor_name: debtorForm.debtor_name.trim(),
        phone: debtorForm.phone,
        reason: debtorForm.reason,
        total_debt: debtorForm.total_debt,
        currency: debtorForm.currency,
        exchange_rate: debtorForm.currency === "USD" ? debtorForm.exchange_rate : "1.00",
        date: debtorForm.date,
        notes: debtorForm.notes,
      };
      return editingDebtorId
        ? apiClient.patch(`/finance/debtors/${editingDebtorId}/`, payload)
        : apiClient.post("/finance/debtors/", payload);
    },
    onSuccess: () => {
      addToast("success", editingDebtorId ? "Qarzdor yozuvi yangilandi!" : "Qarzdor yozuvi saqlandi!");
      setEditingDebtorId(null);
      setFormOpen(null);
      setDebtorForm((p) => ({ ...p, debtor_name: "", phone: "", reason: "", total_debt: "", notes: "" }));
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const debtPayMut = useMutation({
    mutationFn: async () =>
      apiClient.post("/finance/debtor-payments/", {
        debtor: payDebtorTarget?.id,
        amount: debtPayForm.amount,
        currency: debtPayForm.currency,
        exchange_rate: debtPayForm.currency === "USD" ? debtPayForm.exchange_rate : "1.00",
        payment_method: debtPayForm.payment_method,
        date: debtPayForm.date,
        notes: debtPayForm.notes,
      }),
    onSuccess: () => {
      addToast("success", "Qarzdordan to'lov qabul qilindi va kassaga qo'shildi!");
      setPayDebtorTarget(null);
      setDebtPayForm((p) => ({ ...p, amount: "", notes: "" }));
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const supDebtMut = useMutation({
    mutationFn: async () => {
      const payload = {
        project: Number(supDebtForm.project),
        supplier: Number(supDebtForm.supplier),
        category: Number(supDebtForm.category),
        amount: supDebtForm.amount,
        currency: supDebtForm.currency,
        exchange_rate: supDebtForm.currency === "USD" ? supDebtForm.exchange_rate : "1.00",
        date: supDebtForm.date,
        notes: supDebtForm.notes,
      };
      return editingSupDebtId
        ? apiClient.patch(`/finance/opening-supplier-debts/${editingSupDebtId}/`, payload)
        : apiClient.post("/finance/opening-supplier-debts/", payload);
    },
    onSuccess: () => {
      addToast("success", editingSupDebtId ? "Yetkazib beruvchi qarzi yangilandi!" : "Yetkazib beruvchiga eski qarz kiritildi!");
      setEditingSupDebtId(null);
      setFormOpen(null);
      setSupDebtForm((p) => ({ ...p, amount: "", notes: "" }));
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const workerDebtMut = useMutation({
    mutationFn: async () =>
      apiClient.post("/finance/payroll/", {
        project: Number(workerDebtForm.project),
        brigade: workerDebtForm.brigade ? Number(workerDebtForm.brigade) : null,
        worker_or_brigade_name: workerDebtForm.worker_or_brigade_name.trim(),
        work_description: workerDebtForm.work_description,
        accrued_amount_uzs: workerDebtForm.accrued_amount_uzs,
        paid_amount_uzs: "0.00",
        payment_method: "CASH",
        date: workerDebtForm.date,
        notes: workerDebtForm.notes,
      }),
    onSuccess: () => {
      addToast("success", "Ishchi/brigada eski qarzi kiritildi!");
      setFormOpen(null);
      setWorkerDebtForm((p) => ({ ...p, brigade: "", worker_or_brigade_name: "", accrued_amount_uzs: "", notes: "" }));
      refreshAll();
    },
    onError: (e) => setErr(extractErrorMessage(e)),
  });

  const cancelMut = useMutation({
    mutationFn: async ({ endpoint, reason }: { endpoint: string; reason: string }) =>
      apiClient.post(endpoint, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Boshlang'ich qoldiq yozuvi bekor qilindi.");
      setCancelTarget(null);
      setCancelErr("");
      refreshAll();
    },
    onError: (e) => setCancelErr(extractErrorMessage(e)),
  });

  const projectOptions = projects.map((p) => ({ value: String(p.id), label: p.name, keywords: p.code }));
  const selectedStockMat = matList.find((m) => String(m.id) === stockForm.material);
  const stocks = stocksData?.results ?? [];
  const cashRows = cashData?.results ?? [];
  const openExpRows = openExpData?.results ?? [];
  const debtors = debtorsData?.results ?? [];
  const debtorPayments = debtorPaymentsData?.results ?? [];
  const supDebts = supDebtsData?.results ?? [];

  useInsertHotkey(() => {
    setErr("");
    if (tab === "cash") resetCashForm();
    else if (tab === "expenses") resetOpenExpForm();
    else if (tab === "debtors") resetDebtorForm();
    else if (tab === "creditors") resetSupDebtForm();
    else setEditingStockId(null);
    setFormOpen(tab);
  }, canWrite && formOpen === null);

  return (
    <div className="space-y-4">
      {/* Header + Tabs */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900">
            Boshlang&apos;ich qoldiqlarni kiritish (Daftardan ko&apos;chirish)
          </h1>
          <p className="text-[12px] text-slate-600">
            Real ishni boshlashdan oldin ombordagi mahsulotlar, kassadagi naqd/shot, qarzdorlar va eski qarzlarni kiriting
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Boshlang'ich qoldiq turlari">
          {(
            [
              ["stock", "Mahsulotlar qoldig'i", Package],
              ["cash", "Kassa (Naqd / Shot)", Wallet],
              ["expenses", "Ostatka xarajatlar", Receipt],
              ["debtors", "Qarzdorlar (Bizga qarz)", UserCheck],
              ["creditors", "Eski qarzlarimiz", Users],
            ] as [OpeningTab, string, React.ComponentType<{ className?: string }>][]
          ).map(([k, lbl, Icon]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => {
                setErr("");
                setTab(k);
              }}
              className={tab === k ? "excel-btn-primary" : "excel-btn-secondary"}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{lbl}</span>
            </button>
          ))}
        </div>
      </div>

      {err && formOpen === null && !payDebtorTarget && (
        <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
          {err}
        </div>
      )}

      {/* TAB 1: Opening Warehouse Stock */}
      {tab === "stock" && (
        <div className="space-y-3">
          {canWrite && (
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-slate-600">Tahrirlash: ikki marta bosing · Yangi: Insert</span>
              <button type="button" onClick={() => { setEditingStockId(null); setFormOpen("stock"); }} className="excel-btn-primary">
                <Plus className="w-4 h-4" />
                <span>Yangi ombor qoldig&apos;i</span>
              </button>
            </div>
          )}
          {canWrite && (
            <FormaModal
              open={formOpen === "stock"}
              maxWidthClass={editingStockId ? "max-w-2xl" : "max-w-5xl"}
              title={
                editingStockId
                  ? "Ombor qoldig'ini tahrirlash"
                  : "Boshlang'ich ombor qoldig'i — Barcha materiallar jadvali"
              }
              subtitle={
                editingStockId
                  ? undefined
                  : "Faqat omborda mavjud materiallarning miqdorini yozing; bo'sh qoldirilganlari kiritilmaydi"
              }
              onClose={() => {
                setEditingStockId(null);
                setFormOpen(null);
              }}
            >
              {editingStockId ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setErr("");
                    if (!stockForm.project) return setErr("Loyihani tanlang.");
                    if (!stockForm.material) return setErr("Materialni tanlang.");
                    if (!(Number(stockForm.quantity) > 0)) return setErr("Qoldiq miqdori 0 dan katta bo'lishi kerak.");
                    stockMut.mutate();
                  }}
                  className="space-y-3"
                >
                  {err && (
                    <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                      {err}
                    </div>
                  )}
                  <div className="flex items-center gap-2 pb-2 border-b border-[#E2E8F0]">
                    <BookOpenCheck className="w-4 h-4 text-[#107C41]" aria-hidden="true" />
                    <h2 className="font-bold text-[13.5px] text-slate-900">
                      Ombordagi boshlang&apos;ich mahsulot qoldig&apos;i (kassa va yetkazib beruvchi qarziga tegmaydi)
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    <div>
                      <label htmlFor="os-project" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Loyiha *
                      </label>
                      <CatalogSelect
                        kind="project"
                        id="os-project"
                        ariaLabel="Loyiha"
                        variant="form"
                        value={stockForm.project}
                        onChange={(v) => setStockForm({ ...stockForm, project: v })}
                        options={projectOptions}
                      />
                    </div>
                    <div>
                      <label htmlFor="os-material" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Material *
                      </label>
                      <CatalogSelect
                        kind="material"
                        id="os-material"
                        ariaLabel="Material"
                        variant="form"
                        value={stockForm.material}
                        onChange={(v) => {
                          const m = matList.find((x) => String(x.id) === v);
                          setStockForm({ ...stockForm, material: v, input_unit: m?.unit ?? "" });
                        }}
                        options={matList.map((m) => ({
                          value: String(m.id),
                          label: `[${m.category_name}] ${m.name} (${m.unit})`,
                          keywords: m.category_code,
                        }))}
                      />
                    </div>
                    <div>
                      <span className="block text-[11px] font-semibold text-slate-700 mb-1">Qoldiq miqdor *</span>
                      <div className="border border-[#CBD5E1] rounded-[5px] bg-white">
                        <UnitQtyCell
                          mat={selectedStockMat}
                          value={stockForm.quantity}
                          inputUnit={stockForm.input_unit}
                          ariaLabel="Boshlang'ich miqdor"
                          unitAriaLabel="Birlik"
                          onQtyChange={(v) => setStockForm({ ...stockForm, quantity: v })}
                          onUnitChange={(u) => setStockForm({ ...stockForm, input_unit: u })}
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="os-price" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        O&apos;rtacha tannarx (UZS)
                      </label>
                      <NumericInput
                        id="os-price"
                        name="unit_price_uzs"
                        mode="currency"
                        min={0}
                        value={stockForm.unit_price_uzs}
                        onValueChange={(v) => setStockForm({ ...stockForm, unit_price_uzs: v })}
                        className="excel-input w-full text-right"
                      />
                    </div>
                    <div>
                      <label htmlFor="os-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Sana *
                      </label>
                      <input
                        id="os-date"
                        name="date"
                        type="date"
                        required
                        value={stockForm.date}
                        onChange={(e) => setStockForm({ ...stockForm, date: e.target.value })}
                        className="excel-input w-full"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      id="os-notes"
                      name="notes"
                      type="text"
                      aria-label="Izoh"
                      placeholder="Izoh..."
                      value={stockForm.notes}
                      onChange={(e) => setStockForm({ ...stockForm, notes: e.target.value })}
                      className="excel-input flex-1 min-w-[200px]"
                    />
                    <button type="submit" disabled={stockMut.isPending} className="excel-btn-primary">
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{stockMut.isPending ? "Saqlanmoqda..." : "Saqlash"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStockId(null);
                        setFormOpen(null);
                        setStockForm((p) => ({ ...p, material: "", input_unit: "", quantity: "", unit_price_uzs: "0", notes: "" }));
                      }}
                      className="excel-btn-secondary"
                    >
                      Bekor
                    </button>
                  </div>
                </form>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setErr("");
                    if (!(bulkStockHeader.project || defaultProj)) return setErr("Loyihani tanlang.");
                    if (!bulkStockHeader.date) return setErr("Sanani kiriting.");
                    if (filledBulkStockItems.length === 0) {
                      return setErr("Kamida bitta material uchun qoldiq miqdorini kiriting.");
                    }
                    bulkStockMut.mutate();
                  }}
                  className="space-y-3"
                >
                  {err && (
                    <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                      {err}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[#F8FAFC] p-2.5 rounded-[5px] border border-[#E2E8F0]">
                    <div>
                      <label htmlFor="os-bulk-project" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Loyiha *
                      </label>
                      <CatalogSelect
                        kind="project"
                        id="os-bulk-project"
                        ariaLabel="Loyiha"
                        variant="form"
                        value={bulkStockHeader.project || defaultProj}
                        onChange={(v) => setBulkStockHeader((p) => ({ ...p, project: v }))}
                        options={projectOptions}
                      />
                    </div>
                    <div>
                      <label htmlFor="os-bulk-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Sana *
                      </label>
                      <input
                        id="os-bulk-date"
                        type="date"
                        required
                        value={bulkStockHeader.date}
                        onChange={(e) => setBulkStockHeader((p) => ({ ...p, date: e.target.value }))}
                        className="excel-input w-full"
                      />
                    </div>
                    <div>
                      <label htmlFor="os-bulk-notes" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Izoh
                      </label>
                      <input
                        id="os-bulk-notes"
                        type="text"
                        placeholder="Daftardagi boshlang'ich ombor qoldig'i"
                        value={bulkStockHeader.notes}
                        onChange={(e) => setBulkStockHeader((p) => ({ ...p, notes: e.target.value }))}
                        className="excel-input w-full"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" aria-hidden="true" />
                      <input
                        type="text"
                        aria-label="Material qidirish"
                        placeholder="Material nomi yoki turi bo'yicha qidirish..."
                        value={bulkStockSearch}
                        onChange={(e) => setBulkStockSearch(e.target.value)}
                        className="excel-input w-full pl-8 text-[12px]"
                      />
                    </div>
                    <select
                      aria-label="Kategoriya bo'yicha filtr"
                      value={bulkStockCat}
                      onChange={(e) => setBulkStockCat(e.target.value)}
                      className="excel-input text-[12px] min-w-[170px]"
                    >
                      <option value="">Barcha kategoriyalar ({matList.length})</option>
                      {catList.map((c) => (
                        <option key={c.id} value={c.code}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="max-h-[48vh] overflow-auto border border-[#CBD5E1] rounded-[5px]">
                    <table className="excel-table">
                      <thead className="sticky top-0 z-10 bg-[#F8FAFC]">
                        <tr>
                          <th className="w-10 text-center">№</th>
                          <th className="min-w-[120px]">Kategoriya</th>
                          <th className="min-w-[220px]">Material</th>
                          <th className="min-w-[170px]">Qoldiq miqdor (Soni) *</th>
                          <th className="min-w-[140px] text-right">Tannarx (UZS)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredBulkMats.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="text-center py-6 text-slate-500">
                              Mos material topilmadi.
                            </td>
                          </tr>
                        ) : (
                          filteredBulkMats.map((m, idx) => {
                            const entry = bulkStockEntries[m.id];
                            const hasVal = Boolean(entry && Number(entry.quantity) > 0);
                            return (
                              <tr key={m.id} className={hasVal ? "bg-emerald-50/70" : ""}>
                                <td className="excel-row-num">{idx + 1}</td>
                                <td className="text-[11.5px] text-slate-600">{m.category_name}</td>
                                <td className="font-semibold text-slate-900">
                                  {m.name}{" "}
                                  <span className="text-[11px] font-normal text-slate-500">({m.unit})</span>
                                </td>
                                <td className="p-0 align-middle">
                                  <UnitQtyCell
                                    mat={m}
                                    value={entry?.quantity ?? ""}
                                    inputUnit={entry?.input_unit ?? m.unit}
                                    ariaLabel={`${m.name} miqdori`}
                                    unitAriaLabel={`${m.name} birligi`}
                                    onQtyChange={(v) =>
                                      setBulkStockEntries((prev) => ({
                                        ...prev,
                                        [m.id]: {
                                          quantity: v,
                                          input_unit: prev[m.id]?.input_unit ?? m.unit,
                                          unit_price_uzs: prev[m.id]?.unit_price_uzs ?? "",
                                        },
                                      }))
                                    }
                                    onUnitChange={(u) =>
                                      setBulkStockEntries((prev) => ({
                                        ...prev,
                                        [m.id]: {
                                          quantity: prev[m.id]?.quantity ?? "",
                                          input_unit: u,
                                          unit_price_uzs: prev[m.id]?.unit_price_uzs ?? "",
                                        },
                                      }))
                                    }
                                  />
                                </td>
                                <td className="p-0 align-middle">
                                  <NumericInput
                                    aria-label={`${m.name} tannarxi`}
                                    mode="currency"
                                    min={0}
                                    placeholder="0"
                                    value={entry?.unit_price_uzs ?? ""}
                                    onValueChange={(v) =>
                                      setBulkStockEntries((prev) => ({
                                        ...prev,
                                        [m.id]: {
                                          quantity: prev[m.id]?.quantity ?? "",
                                          input_unit: prev[m.id]?.input_unit ?? m.unit,
                                          unit_price_uzs: v,
                                        },
                                      }))
                                    }
                                    className="excel-cell-input text-right"
                                  />
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0]">
                    <div className="text-[12px] text-slate-600">
                      Jami: <strong className="text-slate-900">{matList.length}</strong> ta material ·{" "}
                      Kiritilgan: <strong className="text-[#107C41]">{filledBulkStockItems.length}</strong> ta
                    </div>
                    <div className="flex items-center gap-2">
                      {filledBulkStockItems.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setBulkStockEntries({})}
                          className="excel-btn-secondary"
                        >
                          Tozalash
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingStockId(null);
                          setFormOpen(null);
                        }}
                        className="excel-btn-secondary"
                      >
                        Bekor
                      </button>
                      <button type="submit" disabled={bulkStockMut.isPending} className="excel-btn-primary">
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {bulkStockMut.isPending
                            ? "Saqlanmoqda..."
                            : `Saqlash (${filledBulkStockItems.length} ta)`}
                        </span>
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </FormaModal>
          )}

          <section className="surface-card overflow-x-auto">
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
              Kiritilgan boshlang&apos;ich ombor qoldiqlari ({stocksData?.count ?? 0})
            </div>
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Sana</th>
                  <th>Loyiha</th>
                  <th>Material</th>
                  <th className="text-right">Miqdor</th>
                  <th className="text-right">Tannarx (UZS)</th>
                  <th className="text-right">Jami qiymat (UZS)</th>
                  <th>Izoh</th>
                  {canWrite && <th className="text-right">Amal</th>}
                </tr>
              </thead>
              <tbody>
                {stocks.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-500">
                      Boshlang&apos;ich mahsulot qoldig&apos;i kiritilmagan.
                    </td>
                  </tr>
                ) : (
                  stocks.map((s) => (
                    <tr
                      key={s.id}
                      onDoubleClick={() => {
                        if (isSuperAdmin) startEditStock(s);
                      }}
                      className={isSuperAdmin ? "cursor-pointer" : ""}
                    >
                      <td className="tabular-nums whitespace-nowrap">{s.date}</td>
                      <td>{s.project_name}</td>
                      <td className="font-semibold">{s.material_name}</td>
                      <td className="num-cell">
                        {formatQty(s.quantity)} {s.material_unit}
                        {s.secondary_quantity && Number(s.secondary_quantity) > 0
                          ? ` (${formatQty(s.secondary_quantity)} ${s.material_secondary_unit})`
                          : ""}
                      </td>
                      <td className="num-cell">{formatMoney(s.unit_price_uzs)}</td>
                      <td className="num-cell font-semibold">{formatMoney(s.total_value_uzs)}</td>
                      <td className="text-[12px] text-slate-600">{s.notes || "-"}</td>
                      {canWrite && (
                        <td className="text-right whitespace-nowrap space-x-1">
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => startEditStock(s)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span>Tahrirlash</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/warehouse/opening-stocks/${s.id}/cancel/`,
                                label: `Boshlang'ich ombor #${s.id} (${s.material_name})`,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            <Ban className="w-3 h-3" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <PaginationBar page={page} totalCount={stocksData?.count ?? 0} onPageChange={setPage} />
          </section>
        </div>
      )}

      {/* TAB 2: Opening Cash / Bank Balance */}
      {tab === "cash" && (
        <div className="space-y-3">
          {canWrite && (
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-slate-600">Tahrirlash: ikki marta bosing · Yangi: Insert</span>
              <button type="button" onClick={() => { setErr(""); resetCashForm(); setFormOpen("cash"); }} className="excel-btn-primary">
                <Plus className="w-4 h-4" />
                <span>Yangi kassa qoldig&apos;i</span>
              </button>
            </div>
          )}
          {canWrite && (
            <FormaModal open={formOpen === "cash"} title={editingCashId ? "Kassa qoldig'ini tahrirlash" : "Boshlang'ich kassa qoldig'i"} onClose={() => { setErr(""); resetCashForm(); setFormOpen(null); }}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setErr("");
                if (!cashForm.project) return setErr("Loyihani tanlang.");
                if (!(Number(cashForm.amount) > 0)) return setErr("Summa 0 dan katta bo'lishi kerak.");
                cashMut.mutate();
              }}
              className="space-y-3"
            >
              {err && (
                <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                  {err}
                </div>
              )}
              <h2 className="font-bold text-[13.5px] text-slate-900 pb-2 border-b border-[#E2E8F0]">
                Kassadagi va bank shotidagi boshlang&apos;ich pul qoldig&apos;i
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
                <div>
                  <label htmlFor="oc-project" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Loyiha *
                  </label>
                  <CatalogSelect
                    kind="project"
                    id="oc-project"
                    ariaLabel="Loyiha"
                    variant="form"
                    value={cashForm.project}
                    onChange={(v) => setCashForm({ ...cashForm, project: v })}
                    options={projectOptions}
                  />
                </div>
                <div>
                  <label htmlFor="oc-method" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Qaysi kassa *
                  </label>
                  <select
                    id="oc-method"
                    name="payment_method"
                    value={cashForm.payment_method}
                    onChange={(e) => setCashForm({ ...cashForm, payment_method: e.target.value as PaymentMethod })}
                    className="excel-input w-full bg-white"
                  >
                    <option value="CASH">Naqd kassa</option>
                    <option value="BANK_TRANSFER">Bank shoti</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="oc-currency" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Valyuta / Kurs
                  </label>
                  <div className="flex items-center gap-1">
                    <select
                      id="oc-currency"
                      name="currency"
                      value={cashForm.currency}
                      onChange={(e) => setCashForm({ ...cashForm, currency: e.target.value as Currency })}
                      className="excel-input w-[74px] bg-white shrink-0"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD</option>
                    </select>
                    {cashForm.currency === "USD" ? (
                      <NumericInput
                        id="oc-rate"
                        name="exchange_rate"
                        mode="rate"
                        min={1}
                        value={cashForm.exchange_rate}
                        onValueChange={(v) => setCashForm({ ...cashForm, exchange_rate: v })}
                        className="excel-input w-full text-right min-w-0"
                      />
                    ) : (
                      <span className="excel-input w-full text-center text-slate-500 bg-slate-50 text-[12px]">1 : 1</span>
                    )}
                  </div>
                </div>
                <div>
                  <label htmlFor="oc-amount" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Qoldiq summa ({cashForm.currency}) *
                  </label>
                  <NumericInput
                    id="oc-amount"
                    name="amount"
                    mode="currency"
                    min={0.01}
                    required
                    placeholder="0"
                    value={cashForm.amount}
                    onValueChange={(v) => setCashForm({ ...cashForm, amount: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
                <div>
                  <label htmlFor="oc-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Sana *
                  </label>
                  <input
                    id="oc-date"
                    name="date"
                    type="date"
                    required
                    value={cashForm.date}
                    onChange={(e) => setCashForm({ ...cashForm, date: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="oc-notes"
                  name="notes"
                  type="text"
                  aria-label="Izoh"
                  value={cashForm.notes}
                  onChange={(e) => setCashForm({ ...cashForm, notes: e.target.value })}
                  className="excel-input flex-1 min-w-[200px]"
                />
                <button type="submit" disabled={cashMut.isPending} className="excel-btn-primary">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{cashMut.isPending ? "Saqlanmoqda..." : editingCashId ? "Saqlash" : "Kassaga kiritish"}</span>
                </button>
                {editingCashId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCashId(null);
                      setFormOpen(null);
                      setCashForm((p) => ({ ...p, amount: "", notes: "" }));
                    }}
                    className="excel-btn-secondary"
                  >
                    Bekor
                  </button>
                )}
              </div>
            </form>
            </FormaModal>
          )}

          <section className="surface-card overflow-x-auto">
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
              Kiritilgan kassa boshlang&apos;ich qoldiqlari ({cashData?.count ?? 0})
            </div>
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Sana</th>
                  <th>Loyiha</th>
                  <th>Kassa / Usul</th>
                  <th className="text-right">Summa (UZS)</th>
                  <th>Izoh</th>
                  {canWrite && <th className="text-right">Amal</th>}
                </tr>
              </thead>
              <tbody>
                {cashRows.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 6 : 5} className="text-center py-6 text-slate-500">
                      Kassa boshlang&apos;ich qoldig&apos;i kiritilmagan.
                    </td>
                  </tr>
                ) : (
                  cashRows.map((c) => (
                    <tr
                      key={c.id}
                      onDoubleClick={() => {
                        if (isSuperAdmin) startEditCash(c);
                      }}
                      className={isSuperAdmin ? "cursor-pointer" : ""}
                    >
                      <td className="tabular-nums">{c.date}</td>
                      <td>{c.project_name}</td>
                      <td className="font-medium">{paymentMethodLabel(c.payment_method)}</td>
                      <td className="num-cell font-semibold text-[#15803D]">{formatMoney(c.amount_uzs)}</td>
                      <td className="text-[12px] text-slate-600">{c.notes || "-"}</td>
                      {canWrite && (
                        <td className="text-right whitespace-nowrap space-x-1">
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => startEditCash(c)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span>Tahrirlash</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/finance/revenues/${c.id}/cancel/`,
                                label: `Boshlang'ich kassa #${c.id} (${formatMoney(c.amount_uzs)} UZS)`,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            <Ban className="w-3 h-3" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <PaginationBar page={page} totalCount={cashData?.count ?? 0} onPageChange={setPage} />
          </section>
        </div>
      )}

      {/* TAB 2B: Opening Expenses (Ostatka pul yig'imi / Boshlang'ich xarajatlar) */}
      {tab === "expenses" && (
        <div className="space-y-3">
          {(() => {
            const opshiyCard = dashForExp?.cards?.find((c): c is FinanceTotalCard => c.kind === "finance_total");
            const openUzs = dashForExp?.summary_totals?.opening_expense_uzs ?? "0.00";
            const subUzs = dashForExp?.summary_totals?.subsequent_expense_uzs ?? "0.00";
            const totUzs = opshiyCard?.total_expense_uzs ?? "0.00";
            return (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="surface-card p-3">
                  <div className="text-[11px] text-slate-600 uppercase">Ostatka (Boshlang&apos;ich xarajat)</div>
                  <div className="text-[17px] font-bold tabular-nums text-slate-900 mt-1">{formatMoney(openUzs)}</div>
                </div>
                <div className="surface-card p-3">
                  <div className="text-[11px] text-slate-600 uppercase">Keyingi qilingan xarajatlar</div>
                  <div className="text-[17px] font-bold tabular-nums text-[#107C41] mt-1">{formatMoney(subUzs)}</div>
                </div>
                <div className="surface-card p-3 border-t-2 border-t-[#B91C1C]">
                  <div className="text-[11px] text-slate-600 uppercase">Jami xarajat (Ostatka + Keyingi)</div>
                  <div className="text-[17px] font-bold tabular-nums text-[#B91C1C] mt-1">{formatMoney(totUzs)}</div>
                </div>
              </div>
            );
          })()}

          {canWrite && (
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-slate-600">Tahrirlash: ikki marta bosing · Yangi: Insert</span>
              <button
                type="button"
                onClick={() => {
                  setErr("");
                  resetOpenExpForm();
                  setFormOpen("expenses");
                }}
                className="excel-btn-primary"
              >
                <Plus className="w-4 h-4" />
                <span>Yangi ostatka xarajat</span>
              </button>
            </div>
          )}

          {canWrite && (
            <FormaModal
              open={formOpen === "expenses"}
              title={editingExpId ? "Ostatka xarajatni tahrirlash" : "Boshlang'ich xarajat (Ostatka) kiritish"}
              onClose={() => {
                setErr("");
                resetOpenExpForm();
                setFormOpen(null);
              }}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setErr("");
                  if (!openExpForm.project) return setErr("Loyihani tanlang.");
                  if (!(Number(openExpForm.amount) > 0)) return setErr("Summa 0 dan katta bo'lishi kerak.");
                  openExpMut.mutate();
                }}
                className="space-y-3"
              >
                {err && (
                  <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                    {err}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="oe-project" className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Loyiha *
                    </label>
                    <CatalogSelect
                      kind="project"
                      id="oe-project"
                      ariaLabel="Loyiha"
                      variant="form"
                      value={openExpForm.project}
                      onChange={(v) => setOpenExpForm({ ...openExpForm, project: v })}
                      options={projectOptions}
                    />
                  </div>
                  <div>
                    <label htmlFor="oe-title" className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Nomi / Tavsif *
                    </label>
                    <input
                      id="oe-title"
                      required
                      value={openExpForm.title}
                      onChange={(e) => setOpenExpForm({ ...openExpForm, title: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="oe-method" className="block text-[11px] font-semibold text-slate-700 mb-1">
                      To&apos;lov usuli
                    </label>
                    <select
                      id="oe-method"
                      value={openExpForm.payment_method}
                      onChange={(e) => setOpenExpForm({ ...openExpForm, payment_method: e.target.value as PaymentMethod })}
                      className="excel-input w-full bg-white"
                    >
                      <option value="CASH">Naqd</option>
                      <option value="BANK_TRANSFER">Shotdan</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="oe-currency" className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Valyuta / Kurs
                    </label>
                    <div className="flex items-center gap-1">
                      <select
                        id="oe-currency"
                        value={openExpForm.currency}
                        onChange={(e) => setOpenExpForm({ ...openExpForm, currency: e.target.value as Currency })}
                        className="excel-input w-[74px] bg-white shrink-0"
                      >
                        <option value="UZS">UZS</option>
                        <option value="USD">USD</option>
                      </select>
                      {openExpForm.currency === "USD" ? (
                        <NumericInput
                          id="oe-rate"
                          mode="rate"
                          min={1}
                          value={openExpForm.exchange_rate}
                          onValueChange={(v) => setOpenExpForm({ ...openExpForm, exchange_rate: v })}
                          className="excel-input w-full text-right min-w-0"
                        />
                      ) : (
                        <span className="excel-input w-full text-center text-slate-500 bg-slate-50 text-[12px]">1 : 1</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="oe-amount" className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Summa ({openExpForm.currency}) *
                    </label>
                    <NumericInput
                      id="oe-amount"
                      mode="currency"
                      min={0.01}
                      required
                      placeholder="0"
                      value={openExpForm.amount}
                      onValueChange={(v) => setOpenExpForm({ ...openExpForm, amount: v })}
                      className="excel-input w-full text-right"
                    />
                  </div>
                  <div>
                    <label htmlFor="oe-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Sana *
                    </label>
                    <input
                      id="oe-date"
                      type="date"
                      required
                      value={openExpForm.date}
                      onChange={(e) => setOpenExpForm({ ...openExpForm, date: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                </div>
                <input
                  id="oe-notes"
                  type="text"
                  aria-label="Izoh"
                  placeholder="Izoh (ixtiyoriy)..."
                  value={openExpForm.notes}
                  onChange={(e) => setOpenExpForm({ ...openExpForm, notes: e.target.value })}
                  className="excel-input w-full"
                />
                <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingExpId(null);
                      setFormOpen(null);
                    }}
                    className="excel-btn-secondary"
                  >
                    Bekor
                  </button>
                  <button type="submit" disabled={openExpMut.isPending} className="excel-btn-primary">
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{openExpMut.isPending ? "Saqlanmoqda..." : editingExpId ? "Saqlash" : "Kiritish"}</span>
                  </button>
                </div>
              </form>
            </FormaModal>
          )}

          <section className="surface-card overflow-x-auto">
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
              Kiritilgan boshlang&apos;ich xarajatlar (Ostatka) ({openExpData?.count ?? 0})
            </div>
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Sana</th>
                  <th>Loyiha</th>
                  <th>Nomi</th>
                  <th>Usul</th>
                  <th className="text-right">Summa (UZS)</th>
                  <th>Izoh</th>
                  {canWrite && <th className="text-right">Amal</th>}
                </tr>
              </thead>
              <tbody>
                {openExpRows.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 7 : 6} className="text-center py-6 text-slate-500">
                      Boshlang&apos;ich ostatka xarajatlari kiritilmagan.
                    </td>
                  </tr>
                ) : (
                  openExpRows.map((x) => (
                    <tr
                      key={x.id}
                      onDoubleClick={() => {
                        if (isSuperAdmin) startEditOpenExp(x);
                      }}
                      className={isSuperAdmin ? "cursor-pointer" : ""}
                    >
                      <td className="tabular-nums whitespace-nowrap">{x.date}</td>
                      <td>{x.project_name}</td>
                      <td className="font-semibold">{x.title}</td>
                      <td>{paymentMethodLabel(x.payment_method)}</td>
                      <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(x.amount_uzs)}</td>
                      <td className="text-[12px] text-slate-600">{x.notes || "-"}</td>
                      {canWrite && (
                        <td className="text-right whitespace-nowrap space-x-1">
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => startEditOpenExp(x)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span>Tahrirlash</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/finance/expenses/${x.id}/cancel/`,
                                label: `Ostatka xarajat #${x.id} (${formatMoney(x.amount_uzs)} UZS)`,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            <Ban className="w-3 h-3" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <PaginationBar page={page} totalCount={openExpData?.count ?? 0} onPageChange={setPage} />
          </section>
        </div>
      )}

      {/* TAB 3: Debtors (Receivables) */}
      {tab === "debtors" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="surface-card p-3">
              <div className="text-[12px] font-semibold text-slate-600">
                Jami qarzdorlar qarzi ({debtorsData?.totals?.active_count ?? 0} ta)
              </div>
              <div className="text-[20px] font-bold text-slate-900 tabular-nums mt-1">
                {formatMoney(debtorsData?.totals?.total_uzs)}
              </div>
            </div>
            <div className="surface-card p-3">
              <div className="text-[12px] font-semibold text-slate-600">Qaytarilgan summa (Kassaga)</div>
              <div className="text-[20px] font-bold text-[#15803D] tabular-nums mt-1">
                {formatMoney(debtorsData?.totals?.paid_uzs)}
              </div>
            </div>
            <div className="surface-card p-3">
              <div className="text-[12px] font-semibold text-slate-600">Qolgan olinadigan qarz (UZS)</div>
              <div className="text-[20px] font-bold text-[#B91C1C] tabular-nums mt-1">
                {formatMoney(debtorsData?.totals?.remaining_uzs)}
              </div>
            </div>
          </div>

          {canWrite && (
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-slate-600">Tahrirlash: ikki marta bosing · Yangi: Insert</span>
              <button type="button" onClick={() => { setErr(""); resetDebtorForm(); setFormOpen("debtors"); }} className="excel-btn-primary">
                <Plus className="w-4 h-4" />
                <span>Yangi qarzdor</span>
              </button>
            </div>
          )}

          {canWrite && (
            <FormaModal open={formOpen === "debtors"} title={editingDebtorId ? "Qarzdor yozuvini tahrirlash" : "Yangi qarzdor qo'shish"} onClose={() => { setErr(""); resetDebtorForm(); setFormOpen(null); }}>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setErr("");
                if (!debtorForm.project) return setErr("Loyihani tanlang.");
                if (!debtorForm.debtor_name.trim()) return setErr("Qarzdor ismini kiriting.");
                if (!(Number(debtorForm.total_debt) > 0)) return setErr("Qarz summasi 0 dan katta bo'lishi kerak.");
                debtorMut.mutate();
              }}
              className="space-y-3"
            >
              {err && (
                <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                  {err}
                </div>
              )}
              <h2 className="font-bold text-[13.5px] text-slate-900 pb-2 border-b border-[#E2E8F0]">
                Yangi qarzdor qo&apos;shish (Daftardagi bizga qarzdorlar)
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <div>
                  <label htmlFor="deb-project" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Loyiha *
                  </label>
                  <CatalogSelect
                    kind="project"
                    id="deb-project"
                    ariaLabel="Loyiha"
                    variant="form"
                    value={debtorForm.project}
                    onChange={(v) => setDebtorForm({ ...debtorForm, project: v })}
                    options={projectOptions}
                  />
                </div>
                <div>
                  <label htmlFor="deb-name" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Qarzdor F.I.Sh / Tashkilot *
                  </label>
                  <input
                    id="deb-name"
                    name="debtor_name"
                    required
                    placeholder="Karimov Aziz"
                    value={debtorForm.debtor_name}
                    onChange={(e) => setDebtorForm({ ...debtorForm, debtor_name: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="deb-phone" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Telefon
                  </label>
                  <NumericInput
                    id="deb-phone"
                    name="phone"
                    mode="phone"
                    placeholder="+998 90 ..."
                    value={debtorForm.phone}
                    onValueChange={(v) => setDebtorForm({ ...debtorForm, phone: v })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="deb-reason" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Qarz sababi
                  </label>
                  <input
                    id="deb-reason"
                    name="reason"
                    placeholder="Kvartira №14 / Avans..."
                    value={debtorForm.reason}
                    onChange={(e) => setDebtorForm({ ...debtorForm, reason: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label htmlFor="deb-currency" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Valyuta / Summa *
                  </label>
                  <div className="flex items-center gap-1">
                    <select
                      id="deb-currency"
                      name="currency"
                      value={debtorForm.currency}
                      onChange={(e) => setDebtorForm({ ...debtorForm, currency: e.target.value as Currency })}
                      className="excel-input w-[68px] bg-white shrink-0"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD</option>
                    </select>
                    <NumericInput
                      id="deb-total"
                      name="total_debt"
                      aria-label="Qarz summasi"
                      mode="currency"
                      min={0.01}
                      required
                      placeholder="0"
                      value={debtorForm.total_debt}
                      onValueChange={(v) => setDebtorForm({ ...debtorForm, total_debt: v })}
                      className="excel-input w-full text-right min-w-0"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="deb-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Sana *
                  </label>
                  <input
                    id="deb-date"
                    name="date"
                    type="date"
                    required
                    value={debtorForm.date}
                    onChange={(e) => setDebtorForm({ ...debtorForm, date: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              </div>
              {debtorForm.currency === "USD" && (
                <div className="max-w-[200px]">
                  <label htmlFor="deb-rate" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    USD Kursi
                  </label>
                  <NumericInput
                    id="deb-rate"
                    name="exchange_rate"
                    mode="rate"
                    min={1}
                    value={debtorForm.exchange_rate}
                    onValueChange={(v) => setDebtorForm({ ...debtorForm, exchange_rate: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="deb-notes"
                  name="notes"
                  type="text"
                  aria-label="Izoh"
                  placeholder="Qo'shimcha izoh..."
                  value={debtorForm.notes}
                  onChange={(e) => setDebtorForm({ ...debtorForm, notes: e.target.value })}
                  className="excel-input flex-1 min-w-[200px]"
                />
                <button type="submit" disabled={debtorMut.isPending} className="excel-btn-primary">
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{debtorMut.isPending ? "Saqlanmoqda..." : editingDebtorId ? "Saqlash" : "Qarzdor qo'shish"}</span>
                </button>
                {editingDebtorId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDebtorId(null);
                      setFormOpen(null);
                      setDebtorForm((p) => ({ ...p, debtor_name: "", phone: "", reason: "", total_debt: "", notes: "" }));
                    }}
                    className="excel-btn-secondary"
                  >
                    Bekor
                  </button>
                )}
              </div>
            </form>
            </FormaModal>
          )}

          {payDebtorTarget && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setErr("");
                if (!(Number(debtPayForm.amount) > 0)) return setErr("To'lov summasi 0 dan katta bo'lishi kerak.");
                debtPayMut.mutate();
              }}
              className="surface-card p-4 border-emerald-400 bg-emerald-50/40 space-y-2.5"
            >
              {err && (
                <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                  {err}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-[13px] text-[#0B5C2F]">
                  Qarzdordan to&apos;lov qabul qilish: {payDebtorTarget.name} (Qoldiq: {formatMoney(payDebtorTarget.remaining)} UZS)
                </div>
                <button
                  type="button"
                  onClick={() => setPayDebtorTarget(null)}
                  className="text-[12px] text-slate-600 underline"
                >
                  Yopish
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
                <NumericInput
                  id="dp-amount"
                  name="pay_amount"
                  aria-label="To'lov summasi"
                  mode="currency"
                  min={0.01}
                  required
                  placeholder="Summa"
                  value={debtPayForm.amount}
                  onValueChange={(v) => setDebtPayForm({ ...debtPayForm, amount: v })}
                  className="excel-input text-right bg-white"
                />
                <select
                  id="dp-currency"
                  name="pay_currency"
                  aria-label="Valyuta"
                  value={debtPayForm.currency}
                  onChange={(e) => setDebtPayForm({ ...debtPayForm, currency: e.target.value as Currency })}
                  className="excel-input bg-white"
                >
                  <option value="UZS">UZS</option>
                  <option value="USD">USD</option>
                </select>
                {debtPayForm.currency === "USD" && (
                  <NumericInput
                    id="dp-rate"
                    name="pay_exchange_rate"
                    aria-label="USD Kursi"
                    mode="rate"
                    min={1}
                    placeholder="USD kursi"
                    value={debtPayForm.exchange_rate}
                    onValueChange={(v) => setDebtPayForm({ ...debtPayForm, exchange_rate: v })}
                    className="excel-input text-right bg-white"
                  />
                )}
                <select
                  id="dp-method"
                  name="pay_method"
                  aria-label="Usul"
                  value={debtPayForm.payment_method}
                  onChange={(e) => setDebtPayForm({ ...debtPayForm, payment_method: e.target.value as PaymentMethod })}
                  className="excel-input bg-white"
                >
                  <option value="CASH">Naqd</option>
                  <option value="BANK_TRANSFER">Shotdan</option>
                </select>
                <input
                  id="dp-date"
                  name="pay_date"
                  type="date"
                  aria-label="Sana"
                  value={debtPayForm.date}
                  onChange={(e) => setDebtPayForm({ ...debtPayForm, date: e.target.value })}
                  className="excel-input bg-white"
                />
                <button type="submit" disabled={debtPayMut.isPending} className="excel-btn-primary justify-center">
                  {debtPayMut.isPending ? "Saqlanmoqda..." : "Kassaga qabul qilish"}
                </button>
              </div>
            </form>
          )}

          {/* Debtors Table */}
          <section className="surface-card overflow-x-auto">
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
                  <input
                    id="deb-search"
                    name="deb_search"
                    type="text"
                    value={debtorSearch}
                    onChange={(e) => {
                      setPage(1);
                      setDebtorSearch(e.target.value);
                    }}
                    aria-label="Qarzdor qidirish"
                    placeholder="Qarzdor, telefon, sabab..."
                    className="excel-input text-[12px] pl-8 py-1 bg-white w-full"
                  />
                </div>
                <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPage(1);
                      setOnlyDebt(false);
                    }}
                    className={`px-2 py-0.5 rounded text-[11.5px] font-medium ${!onlyDebt ? "bg-[#107C41] text-white" : "text-slate-600"}`}
                  >
                    Hammasi
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPage(1);
                      setOnlyDebt(true);
                    }}
                    className={`px-2 py-0.5 rounded text-[11.5px] font-medium ${onlyDebt ? "bg-[#B91C1C] text-white" : "text-slate-600"}`}
                  >
                    Qarzi borlar
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <DatePeriodPicker
                  value={debtorPeriod}
                  onChange={(next) => {
                    setPage(1);
                    setDebtorPeriod(next);
                  }}
                  onExportExcel={() =>
                    downloadReport(
                      "excel",
                      { report: "debtors", project: selectedProjectId, date_from: debtorPeriod.dateFrom || undefined, date_to: debtorPeriod.dateTo || undefined },
                      `qarzdorlar_${periodFileSuffix(debtorPeriod)}.xlsx`
                    )
                  }
                  onExportPdf={() =>
                    downloadReport(
                      "pdf",
                      { report: "debtors", project: selectedProjectId, date_from: debtorPeriod.dateFrom || undefined, date_to: debtorPeriod.dateTo || undefined },
                      `qarzdorlar_${periodFileSuffix(debtorPeriod)}.pdf`
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "excel",
                      { report: "debtors", project: selectedProjectId, date_from: debtorPeriod.dateFrom || undefined, date_to: debtorPeriod.dateTo || undefined },
                      `qarzdorlar_${periodFileSuffix(debtorPeriod)}.xlsx`
                    )
                  }
                  className="excel-btn-secondary py-1 text-[12px]"
                >
                  <Download className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "pdf",
                      { report: "debtors", project: selectedProjectId, date_from: debtorPeriod.dateFrom || undefined, date_to: debtorPeriod.dateTo || undefined },
                      `qarzdorlar_${periodFileSuffix(debtorPeriod)}.pdf`
                    )
                  }
                  className="excel-btn-secondary py-1 text-[12px]"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>PDF</span>
                </button>
              </div>
            </div>

            <table className="excel-table">
              <thead>
                <tr>
                  <SortableTh label="Sana" field="date" ordering={debtorOrder} onSort={(o) => { setPage(1); setDebtorOrder(o); }} />
                  <SortableTh label="Loyiha" field="project__name" ordering={debtorOrder} onSort={(o) => { setPage(1); setDebtorOrder(o); }} />
                  <SortableTh label="Qarzdor" field="debtor_name" ordering={debtorOrder} onSort={(o) => { setPage(1); setDebtorOrder(o); }} />
                  <th>Sabab</th>
                  <SortableTh label="Jami qarz (UZS)" field="total_debt_uzs" ordering={debtorOrder} onSort={(o) => { setPage(1); setDebtorOrder(o); }} align="right" />
                  <SortableTh label="To'langan" field="paid_uzs_agg" ordering={debtorOrder} onSort={(o) => { setPage(1); setDebtorOrder(o); }} align="right" />
                  <th className="text-right">Qoldiq</th>
                  {canWrite && <th className="text-right">Amal</th>}
                </tr>
              </thead>
              <tbody>
                {debtors.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 8 : 7} className="text-center py-6 text-slate-500">
                      Qarzdorlar topilmadi.
                    </td>
                  </tr>
                ) : (
                  debtors.map((d) => {
                    const rem = Number(d.debt_uzs);
                    return (
                      <tr
                        key={d.id}
                        onDoubleClick={() => {
                          if (isSuperAdmin && !d.is_cancelled) startEditDebtor(d);
                        }}
                        className={`${isSuperAdmin && !d.is_cancelled ? "cursor-pointer " : ""}${d.is_cancelled ? "row-cancelled" : ""}`}
                      >
                        <td className="tabular-nums whitespace-nowrap">{d.date}</td>
                        <td>{d.project_name}</td>
                        <td>
                          <div className="font-semibold text-slate-900">{d.debtor_name}</div>
                          {d.phone && <div className="text-[11px] text-slate-500">{d.phone}</div>}
                        </td>
                        <td className="text-[12px] text-slate-600">{d.reason || "-"}</td>
                        <td className="num-cell">{formatMoney(d.total_debt_uzs)}</td>
                        <td className="num-cell font-semibold text-[#15803D]">{formatMoney(d.paid_uzs)}</td>
                        <td className={`num-cell font-semibold ${rem > 0 ? "text-[#B91C1C]" : "text-slate-500"}`}>
                          {rem > 0 ? formatMoney(rem) : "Yopilgan"}
                        </td>
                        {canWrite && (
                          <td className="text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {rem > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setErr("");
                                    setPayDebtorTarget({ id: d.id, name: d.debtor_name, remaining: rem });
                                    setDebtPayForm({
                                      amount: String(rem),
                                      currency: "UZS",
                                      exchange_rate: defaultRate,
                                      payment_method: "CASH",
                                      date: todayISO(),
                                      notes: "",
                                    });
                                  }}
                                  className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-[#107C41] hover:bg-emerald-100"
                                >
                                  To&apos;lov qabul
                                </button>
                              )}
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => startEditDebtor(d)}
                                  className="px-2 py-0.5 rounded text-[11px] font-medium text-[#107C41] hover:bg-emerald-50"
                                >
                                  Tahrirlash
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setCancelErr("");
                                  setCancelTarget({
                                    endpoint: `/finance/debtors/${d.id}/cancel/`,
                                    label: `Qarzdor #${d.id} — ${d.debtor_name}`,
                                  });
                                }}
                                className="px-2 py-0.5 rounded text-[11px] text-[#B91C1C] hover:bg-red-50"
                              >
                                Bekor
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <PaginationBar page={page} totalCount={debtorsData?.count ?? 0} onPageChange={setPage} />
          </section>

          {debtorPayments.length > 0 && (
            <section className="surface-card overflow-x-auto">
              <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[12.5px] text-slate-900">
                Qarzdorlardan qabul qilingan so&apos;nggi to&apos;lovlar
              </div>
              <table className="excel-table">
                <thead>
                  <tr>
                    <th>Sana</th>
                    <th>Qarzdor</th>
                    <th>Usul</th>
                    <th className="text-right">Summa (UZS)</th>
                    {canWrite && <th className="text-right">Amal</th>}
                  </tr>
                </thead>
                <tbody>
                  {debtorPayments.map((dp) => (
                    <tr key={dp.id}>
                      <td className="tabular-nums">{dp.date}</td>
                      <td className="font-medium">{dp.debtor_name}</td>
                      <td>{paymentMethodLabel(dp.payment_method)}</td>
                      <td className="num-cell font-semibold text-[#15803D]">{formatMoney(dp.amount_uzs)}</td>
                      {canWrite && (
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/finance/debtor-payments/${dp.id}/cancel/`,
                                label: `Qarzdor to'lovi #${dp.id} (${dp.debtor_name})`,
                              });
                            }}
                            className="px-2 py-0.5 text-[11px] text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            Bekor
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}

      {/* TAB 4: Creditors (Supplier opening debt & Worker old debt) */}
      {tab === "creditors" && (
        <div className="space-y-4">
          {canWrite && (
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-slate-600">Tahrirlash: ikki marta bosing · Yangi: Insert</span>
              <button type="button" onClick={() => { setErr(""); resetSupDebtForm(); setFormOpen("creditors"); }} className="excel-btn-primary">
                <Plus className="w-4 h-4" />
                <span>Yangi eski qarz</span>
              </button>
            </div>
          )}
          {canWrite && (
            <FormaModal open={formOpen === "creditors"} title="Eski qarzlarni kiritish" onClose={() => { setErr(""); resetSupDebtForm(); setFormOpen(null); }}>
            <div className="space-y-3">
              {err && (
                <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
                  {err}
                </div>
              )}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setErr("");
                  if (!supDebtForm.project || !supDebtForm.supplier || !supDebtForm.category) {
                    return setErr("Loyiha, yetkazib beruvchi va kategoriyani tanlang.");
                  }
                  if (!(Number(supDebtForm.amount) > 0)) return setErr("Qarz summasi 0 dan katta bo'lishi kerak.");
                  supDebtMut.mutate();
                }}
                className="surface-card p-4 space-y-2.5"
              >
                <h2 className="font-bold text-[13.5px] text-slate-900 pb-2 border-b border-[#E2E8F0]">
                  Yetkazib beruvchiga eski qarz (tovarsiz)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="sd-project" className="block text-[11px] font-semibold text-slate-700 mb-1">Loyiha *</label>
                    <CatalogSelect
                      kind="project"
                      id="sd-project"
                      ariaLabel="Loyiha"
                      variant="form"
                      value={supDebtForm.project}
                      onChange={(v) => setSupDebtForm({ ...supDebtForm, project: v })}
                      options={projectOptions}
                    />
                  </div>
                  <div>
                    <label htmlFor="sd-sup" className="block text-[11px] font-semibold text-slate-700 mb-1">Yetkazib beruvchi *</label>
                    <CatalogSelect
                      kind="supplier"
                      id="sd-sup"
                      ariaLabel="Yetkazib beruvchi"
                      variant="form"
                      value={supDebtForm.supplier}
                      onChange={(v) => setSupDebtForm({ ...supDebtForm, supplier: v })}
                      options={suppliers.map((s) => ({ value: String(s.id), label: s.name }))}
                    />
                  </div>
                  <div>
                    <label htmlFor="sd-cat" className="block text-[11px] font-semibold text-slate-700 mb-1">Kategoriya *</label>
                    <CatalogSelect
                      kind="category"
                      id="sd-cat"
                      ariaLabel="Kategoriya"
                      variant="form"
                      value={supDebtForm.category}
                      onChange={(v) => setSupDebtForm({ ...supDebtForm, category: v })}
                      options={catList.map((c) => ({ value: String(c.id), label: c.name, keywords: c.code }))}
                      searchPlaceholder="Kategoriya izlash..."
                    />
                  </div>
                  <div>
                    <label htmlFor="sd-amt" className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Qarz ({supDebtForm.currency}) *
                    </label>
                    <NumericInput
                      id="sd-amt"
                      name="sup_debt_amount"
                      mode="currency"
                      min={0.01}
                      required
                      value={supDebtForm.amount}
                      onValueChange={(v) => setSupDebtForm({ ...supDebtForm, amount: v })}
                      className="excel-input w-full text-right"
                    />
                  </div>
                  <div>
                    <label htmlFor="sd-curr" className="block text-[11px] font-semibold text-slate-700 mb-1">Valyuta</label>
                    <select
                      id="sd-curr"
                      value={supDebtForm.currency}
                      onChange={(e) => setSupDebtForm({ ...supDebtForm, currency: e.target.value as Currency })}
                      className="excel-input w-full bg-white"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD ($)</option>
                    </select>
                  </div>
                  {supDebtForm.currency === "USD" && (
                    <div>
                      <label htmlFor="sd-rate" className="block text-[11px] font-semibold text-slate-700 mb-1">USD kursi</label>
                      <NumericInput
                        id="sd-rate"
                        mode="rate"
                        min={1}
                        required
                        value={supDebtForm.exchange_rate}
                        onValueChange={(v) => setSupDebtForm({ ...supDebtForm, exchange_rate: v })}
                        className="excel-input w-full text-right"
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="sd-date"
                    name="sd_date"
                    type="date"
                    aria-label="Sana"
                    value={supDebtForm.date}
                    onChange={(e) => setSupDebtForm({ ...supDebtForm, date: e.target.value })}
                    className="excel-input"
                  />
                  <input
                    id="sd-notes"
                    name="sd_notes"
                    type="text"
                    aria-label="Izoh"
                    value={supDebtForm.notes}
                    onChange={(e) => setSupDebtForm({ ...supDebtForm, notes: e.target.value })}
                    className="excel-input flex-1 min-w-0"
                  />
                  <button type="submit" disabled={supDebtMut.isPending} className="excel-btn-primary">
                    {supDebtMut.isPending ? "Saqlanmoqda..." : editingSupDebtId ? "Yangilash" : "Saqlash"}
                  </button>
                  {editingSupDebtId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSupDebtId(null);
                        setSupDebtForm((p) => ({ ...p, amount: "", notes: "" }));
                      }}
                      className="excel-btn-secondary"
                    >
                      Bekor
                    </button>
                  )}
                </div>
              </form>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setErr("");
                  if (!workerDebtForm.project || (!workerDebtForm.brigade && !workerDebtForm.worker_or_brigade_name.trim())) {
                    return setErr("Loyiha va brigadani tanlang.");
                  }
                  if (!(Number(workerDebtForm.accrued_amount_uzs) > 0)) {
                    return setErr("Eski ish haqi qarzi 0 dan katta bo'lishi kerak.");
                  }
                  workerDebtMut.mutate();
                }}
                className="surface-card p-4 space-y-2.5"
              >
                <h2 className="font-bold text-[13.5px] text-slate-900 pb-2 border-b border-[#E2E8F0]">
                  Ishchi / Brigadaga eski oylik qarzi
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="wd-project" className="block text-[11px] font-semibold text-slate-700 mb-1">Loyiha *</label>
                    <CatalogSelect
                      kind="project"
                      id="wd-project"
                      ariaLabel="Loyiha"
                      variant="form"
                      value={workerDebtForm.project}
                      onChange={(v) =>
                        setWorkerDebtForm((prev) => ({
                          ...prev,
                          project: v,
                          ...(v !== prev.project ? { brigade: "", worker_or_brigade_name: "" } : {}),
                        }))
                      }
                      options={projectOptions}
                    />
                  </div>
                  <div>
                    <label htmlFor="wd-brigade" className="block text-[11px] font-semibold text-slate-700 mb-1">Brigada / Ishchi *</label>
                    <CatalogSelect
                      kind="brigade"
                      id="wd-brigade"
                      ariaLabel="Brigada tanlash"
                      variant="form"
                      value={workerDebtForm.brigade}
                      onChange={(v) => {
                        const br = brigades.find((b) => String(b.id) === v);
                        setWorkerDebtForm({
                          ...workerDebtForm,
                          brigade: v,
                          worker_or_brigade_name: br?.name ?? "",
                        });
                      }}
                      options={brigades.map((b) => ({
                        value: String(b.id),
                        label: b.specialty ? `${b.name} (${b.specialty})` : b.name,
                        keywords: `${b.leader_name} ${b.phone}`,
                      }))}
                      placeholder="Brigadani tanlang..."
                      searchPlaceholder="Brigada izlash..."
                    />
                  </div>
                  <div>
                    <label htmlFor="wd-desc" className="block text-[11px] font-semibold text-slate-700 mb-1">Ish tavsifi</label>
                    <input
                      id="wd-desc"
                      name="work_description"
                      value={workerDebtForm.work_description}
                      onChange={(e) => setWorkerDebtForm({ ...workerDebtForm, work_description: e.target.value })}
                      className="excel-input w-full"
                    />
                  </div>
                  <div>
                    <label htmlFor="wd-amt" className="block text-[11px] font-semibold text-slate-700 mb-1">Qarz summasi (UZS) *</label>
                    <NumericInput
                      id="wd-amt"
                      name="worker_debt_uzs"
                      mode="currency"
                      min={0.01}
                      required
                      value={workerDebtForm.accrued_amount_uzs}
                      onValueChange={(v) => setWorkerDebtForm({ ...workerDebtForm, accrued_amount_uzs: v })}
                      className="excel-input w-full text-right"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id="wd-date"
                    name="wd_date"
                    type="date"
                    aria-label="Sana"
                    value={workerDebtForm.date}
                    onChange={(e) => setWorkerDebtForm({ ...workerDebtForm, date: e.target.value })}
                    className="excel-input"
                  />
                  <input
                    id="wd-notes"
                    name="wd_notes"
                    type="text"
                    aria-label="Izoh"
                    placeholder="Izoh..."
                    value={workerDebtForm.notes}
                    onChange={(e) => setWorkerDebtForm({ ...workerDebtForm, notes: e.target.value })}
                    className="excel-input flex-1 min-w-0"
                  />
                  <button type="submit" disabled={workerDebtMut.isPending} className="excel-btn-primary">
                    Saqlash
                  </button>
                </div>
              </form>
            </div>
            </div>
            </FormaModal>
          )}

          <section className="surface-card overflow-x-auto">
            <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
              Yetkazib beruvchilarga boshlang&apos;ich qarzlar ({supDebtsData?.count ?? 0})
            </div>
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Sana</th>
                  <th>Loyiha</th>
                  <th>Yetkazib beruvchi</th>
                  <th>Kategoriya</th>
                  <th className="text-right">Summa (UZS)</th>
                  <th>Izoh</th>
                  {canWrite && <th className="text-right">Amal</th>}
                </tr>
              </thead>
              <tbody>
                {supDebts.length === 0 ? (
                  <tr>
                    <td colSpan={canWrite ? 7 : 6} className="text-center py-6 text-slate-500">
                      Tovarsiz boshlang&apos;ich qarzlar kiritilmagan.
                    </td>
                  </tr>
                ) : (
                  supDebts.map((s) => (
                    <tr
                      key={s.id}
                      onDoubleClick={() => {
                        if (isSuperAdmin) startEditSupDebt(s);
                      }}
                      className={isSuperAdmin ? "cursor-pointer" : ""}
                    >
                      <td className="tabular-nums">{s.date}</td>
                      <td>{s.project_name}</td>
                      <td className="font-semibold">{s.supplier_name}</td>
                      <td>{s.category_name}</td>
                      <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(s.amount_uzs)}</td>
                      <td className="text-[12px] text-slate-600">{s.notes || "-"}</td>
                      {canWrite && (
                        <td className="text-right whitespace-nowrap space-x-1">
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => startEditSupDebt(s)}
                              className="px-2 py-0.5 text-[11px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                            >
                              Tahrirlash
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                endpoint: `/finance/opening-supplier-debts/${s.id}/cancel/`,
                                label: `Yetkazib beruvchi eski qarzi #${s.id} (${s.supplier_name})`,
                              });
                            }}
                            className="px-2 py-0.5 text-[11px] text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            Bekor
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <PaginationBar page={page} totalCount={supDebtsData?.count ?? 0} onPageChange={setPage} />
          </section>
        </div>
      )}

      <CancelModal
        open={Boolean(cancelTarget)}
        title={cancelTarget?.label ?? ""}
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
