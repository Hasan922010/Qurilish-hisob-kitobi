import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CopyPlus, FileDown, List, Plus, Printer, RotateCcw, Send } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { type SelectOption } from "../components/SearchableSelect";
import { DocPrintModal, type DocPrintPayload } from "../components/desk/DocPrintModal";
import { DeskFinanceSheets } from "../components/desk/DeskFinanceSheets";
import { DeskHousingSheets } from "../components/desk/DeskHousingSheets";
import { DeskRecentSheet, type DeskTabKey } from "../components/desk/DeskRecentSheet";
import { DeskWarehouseSheets } from "../components/desk/DeskWarehouseSheets";
import { useAuthStore } from "../store/useAuthStore";
import { calcRowUzs, calcUzs } from "../components/desk/ExcelSheetFrame";
import {
  DEFAULT_RATE,
  DESK_ENDPOINT_MAP,
  loadDocDraft,
  type AllowanceRow,
  type BaseDocHeader,
  type CurrencyDocHeader,
  type DocOps,
  type ExpenseRow,
  type ExtraExpenseRow,
  type HousePaymentRow,
  type HousePurchaseRow,
  type IncomeDocHeader,
  type IncomeRow,
  type PaymentRow,
  type PayrollDocHeader,
  type PayrollRow,
  type RevenueRow,
  type SheetOps,
  type SubmitAtomicDocFn,
  type TransferDocHeader,
  type TransferRow,
} from "../components/desk/DeskCommon";
import { useUIStore } from "../store/useUIStore";
import { clearDraft, hasDraft, saveDraft } from "../utils/drafts";
import { todayISO } from "../utils/format";
import type {
  Brigade,
  ConstructionProject,
  Currency,
  DocumentGroup,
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
  ["houses", "Sotib olingan uylar"],
  ["rent", "Kvartira puli (Ijara)"],
  ["revenue", "Pul yig'imi"],
];

export function OperatorDeskPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const isSuperAdmin = user?.role === "SUPERADMIN";
  const addToast = useUIStore((s) => s.addToast);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const hydratedDocKeyRef = useRef("");
  const prevOpenedDocIdRef = useRef<number | null>(null);
  const skipDraftResetRef = useRef(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelErr, setCancelErr] = useState("");
  const [printPayload, setPrintPayload] = useState<DocPrintPayload | null>(null);

  const rawParamTab = searchParams.get("tab");
  const rawParamSub = searchParams.get("sub");
  const rawTab = (
    rawParamTab === "housing"
      ? rawParamSub === "allowance"
        ? "rent"
        : "houses"
      : rawParamTab
  ) as DeskTabKey | null;
  const tab: DeskTabKey = rawTab && TAB_LABELS.some(([k]) => k === rawTab) ? rawTab : "income";
  const categoryFilter = (searchParams.get("category") || "").trim().toUpperCase();
  const [payrollMode, setPayrollMode] = useState<"payroll" | "extra">("payroll");
  const [housingSub, setHousingSub] = useState<"house_purchase" | "house_payment">("house_purchase");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [restoredNotice, setRestoredNotice] = useState(false);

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
  const { data: stocks } = useQuery<ProjectStock[]>({
    queryKey: ["project-stocks", "all"],
    queryFn: async () => (await apiClient.get("/warehouse/stocks/")).data,
  });
  const { data: housesData } = useQuery<Paginated<HousePurchase>>({
    queryKey: ["house-purchases", "for-desk"],
    queryFn: async () =>
      (await apiClient.get("/finance/house-purchases/", { params: { page_size: 500, is_cancelled: "false" } })).data,
  });
  const { data: sysSettings } = useQuery<SystemSettings>({
    queryKey: ["system-settings"],
    queryFn: async () => (await apiClient.get("/auth/settings/")).data,
  });

  const projects = projectsData?.results ?? [];
  const suppliers = suppliersData?.results ?? [];
  const matList = materials ?? [];
  const catList = categories ?? [];
  const houseList = housesData?.results ?? [];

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
      label: `[${m.category_name}] ${m.name} (${m.unit}${
        m.secondary_unit && Number(m.secondary_per_unit) > 0
          ? ` · 1=${Number(m.secondary_per_unit)} ${m.secondary_unit}`
          : ""
      })`,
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

  const preferredProjectId = selectedProjectId ? String(selectedProjectId) : projects[0] ? String(projects[0].id) : "";
  const effectiveCurrency: Currency = sysSettings?.default_currency ?? "UZS";
  const effectiveRate = sysSettings?.default_usd_rate ? String(Math.round(Number(sysSettings.default_usd_rate))) : DEFAULT_RATE;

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
  const makeExpenseDoc = (): BaseDocHeader => ({ project: preferredProjectId, date: todayISO(), notes: "" });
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
  const makeTransferRow = (): TransferRow => ({ material: "", input_unit: "", quantity: "", secondary_quantity: "" });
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
    brigade: "",
    worker_or_brigade_name: "",
    work_description: "",
    accrued_amount_uzs: "",
    paid_amount_uzs: "",
  });
  const makeExtraRow = (): ExtraExpenseRow => ({ expense_category: "EXTRA", title: "", amount: "" });
  const makeRevenueRow = (): RevenueRow => ({ source_type: "APARTMENT_SALE", payer_name: "", apartment_info: "", amount: "" });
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

  const [houseRows, setHouseRows] = useState<HousePurchaseRow[]>(() => loadDocDraft("sheet_house", makeIncomeDoc, makeHouseRow).rows);
  const [housePayRows, setHousePayRows] = useState<HousePaymentRow[]>(() => loadDocDraft("sheet_house_pay", makeIncomeDoc, makeHousePayRow).rows);
  const [allowanceRows, setAllowanceRows] = useState<AllowanceRow[]>(() => loadDocDraft("sheet_allowance", makeIncomeDoc, makeAllowanceRow).rows);

  const brigadeProjectParam = payrollDoc.project || (selectedProjectId ? String(selectedProjectId) : "");
  const { data: brigades = [] } = useQuery<Brigade[]>({
    queryKey: ["brigades", brigadeProjectParam || null],
    queryFn: async () =>
      (await apiClient.get("/finance/brigades/", { params: { project: brigadeProjectParam } })).data,
    enabled: Boolean(brigadeProjectParam),
  });
  const brigadeOptions = useMemo<SelectOption[]>(
    () =>
      brigades.map((b) => ({
        value: String(b.id),
        label: b.specialty ? `${b.name} (${b.specialty})` : b.name,
        keywords: `${b.leader_name} ${b.phone} ${b.specialty}`,
      })),
    [brigades]
  );

  const canEditExisting = isSuperAdmin || Boolean(sysSettings?.allow_operator_edit);
  const qDoc = searchParams.get("doc");
  const qDocGroup = searchParams.get("doc_group");
  const openedDocGroupId = qDocGroup && /^\d+$/.test(qDocGroup) ? Number(qDocGroup) : null;
  const openedDocId = qDoc && /^\d+$/.test(qDoc) ? Number(qDoc) : null;
  const isAnyOpened = openedDocId !== null || openedDocGroupId !== null;
  const viewMode: "list" | "form" =
    isAnyOpened ||
    searchParams.get("mode") === "form" ||
    Boolean(searchParams.get("category")) ||
    Boolean(searchParams.get("house"))
      ? "form"
      : "list";

  const activeViewKey =
    tab === "payroll"
      ? `payroll:${payrollMode}`
      : tab === "houses"
      ? `houses:${housingSub}`
      : tab;

  const VIEW_DOC_TYPE: Partial<Record<string, DocumentGroup["doc_type"]>> = {
    income: "INCOME",
    expense: "EXPENSE",
    transfer: "TRANSFER",
    payment: "PAYMENT",
    "payroll:payroll": "PAYROLL",
    "payroll:extra": "EXTRA",
    "houses:house_purchase": "HOUSE_PURCHASE",
    "houses:house_payment": "HOUSE_PAYMENT",
    rent: "ALLOWANCE",
    revenue: "REVENUE",
  };
  const currentDocType = VIEW_DOC_TYPE[activeViewKey];

  const docEndpoint = DESK_ENDPOINT_MAP[activeViewKey];
  const {
    data: openedDoc,
    isLoading: openedDocLoading,
    isError: openedDocIsError,
    error: openedDocError,
  } = useQuery<Record<string, unknown>>({
    queryKey: ["desk-doc", activeViewKey, openedDocId],
    queryFn: async () => (await apiClient.get(`${docEndpoint}${openedDocId}/`)).data,
    enabled: Boolean(openedDocId !== null && docEndpoint),
  });

  const {
    data: openedGroup,
    isLoading: openedGroupLoading,
    isError: openedGroupIsError,
    error: openedGroupError,
  } = useQuery<DocumentGroup>({
    queryKey: ["desk-doc-group", openedDocGroupId],
    queryFn: async () => (await apiClient.get(`/warehouse/documents/${openedDocGroupId}/`)).data,
    enabled: Boolean(openedDocGroupId !== null),
  });

  const cancelOpenedDocMut = useMutation({
    mutationFn: async (reason: string) =>
      openedDocGroupId !== null
        ? apiClient.post(`/warehouse/documents/${openedDocGroupId}/cancel/`, { cancel_reason: reason })
        : apiClient.post(`${docEndpoint}${openedDocId}/cancel/`, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Hujjat bekor qilindi va hisob-kitob yangilandi.");
      setCancelOpen(false);
      setCancelErr("");
      queryClient.invalidateQueries();
      if (openedDocGroupId !== null) goToList();
    },
    onError: (err) => setCancelErr(extractErrorMessage(err)),
  });

  const postGroupMut = useMutation({
    mutationFn: async (groupId: number) => apiClient.post(`/warehouse/documents/${groupId}/post/`, {}),
    onSuccess: (res) => {
      addToast("success", `Hujjat ${res.data.doc_number} o'tkazildi!`);
      queryClient.invalidateQueries();
      goToList();
    },
    onError: (err) => setError(extractErrorMessage(err)),
  });

  const unpostGroupMut = useMutation({
    mutationFn: async (groupId: number) =>
      apiClient.post(`/warehouse/documents/${groupId}/unpost/`, { reason: "Qayta tahrirlash uchun qoralamaga qaytarildi" }),
    onSuccess: () => {
      addToast("warning", "O'tkazish bekor qilindi — hujjat Qoralama holatiga qaytdi. Endi barcha qatorlarni tahrirlashingiz mumkin.");
      hydratedDocKeyRef.current = "";
      queryClient.invalidateQueries();
    },
    onError: (err) => setError(extractErrorMessage(err)),
  });

  const goToList = (nextTab: DeskTabKey = tab) => {
    const p: Record<string, string> = { tab: nextTab };
    if (nextTab === "houses") p.sub = housingSub;
    if (nextTab === "payroll") p.payroll_mode = payrollMode;
    setSearchParams(p);
  };

  const goToNewForm = (nextTab: DeskTabKey = tab) => {
    const p: Record<string, string> = { tab: nextTab, mode: "form" };
    if (nextTab === "houses") p.sub = housingSub;
    if (nextTab === "payroll") p.payroll_mode = payrollMode;
    setSearchParams(p);
  };

  const goToDoc = (id: number, docGroupId?: number | null) => {
    const p: Record<string, string> = { tab };
    if (docGroupId) {
      p.doc_group = String(docGroupId);
    } else {
      p.doc = String(id);
    }
    if (tab === "houses") p.sub = housingSub;
    if (tab === "payroll") p.payroll_mode = payrollMode;
    setSearchParams(p);
  };

  const goToGroupDoc = (groupId: number) => {
    const p: Record<string, string> = { tab, doc_group: String(groupId) };
    if (tab === "houses") p.sub = housingSub;
    if (tab === "payroll") p.payroll_mode = payrollMode;
    setSearchParams(p);
  };

  const activeDraftKey =
    tab === "payroll"
      ? payrollMode === "payroll"
        ? "sheet_payroll"
        : "sheet_extra"
      : tab === "houses"
      ? housingSub === "house_purchase"
        ? "sheet_house"
        : "sheet_house_pay"
      : tab === "rent"
      ? "sheet_allowance"
      : `sheet_${tab}`;

  useEffect(() => {
    const qTab = searchParams.get("tab");
    const qPayroll = searchParams.get("payroll_mode");
    if (qTab === "payroll" && (qPayroll === "payroll" || qPayroll === "extra")) {
      setPayrollMode(qPayroll);
    }
    const qSub = searchParams.get("sub");
    const qHouse = searchParams.get("house");
    if ((qTab === "houses" || qTab === "housing") && (qSub === "house_purchase" || qSub === "house_payment")) {
      setHousingSub(qSub);
      if (qSub === "house_payment" && qHouse) {
        setHousePayRows((prev) => prev.map((r, i) => (i === 0 ? { ...r, house_purchase: qHouse } : r)));
      }
    }
  }, [searchParams]);

  useEffect(() => {
    if (!openedGroup) return;
    if (openedGroup.doc_type === "PAYROLL") setPayrollMode("payroll");
    else if (openedGroup.doc_type === "EXTRA") setPayrollMode("extra");
    else if (openedGroup.doc_type === "HOUSE_PURCHASE") setHousingSub("house_purchase");
    else if (openedGroup.doc_type === "HOUSE_PAYMENT") setHousingSub("house_payment");
  }, [openedGroup]);

  // Only strip off-category draft rows when that category actually has materials, and sync localStorage cleanly
  useEffect(() => {
    if (!categoryFilter || matList.length === 0) return;
    const hasScoped = matList.some((m) => m.category_code.toUpperCase() === categoryFilter);
    if (!hasScoped) return;
    const isMatch = (matId: string) => {
      if (!matId) return true;
      const m = matList.find((x) => String(x.id) === matId);
      return Boolean(m && m.category_code.toUpperCase() === categoryFilter);
    };
    if (tab === "expense" && expenseRows.some((r) => !isMatch(r.material))) {
      const next = expenseRows.map((r) => (isMatch(r.material) ? r : makeExpenseRow()));
      setExpenseRows(next);
      if (next.every((r) => !r.material && !r.quantity && !r.block_or_floor)) {
        clearDraft("sheet_expense");
        setRestoredNotice(false);
      } else {
        saveDraft("sheet_expense", { header: expenseDoc, rows: next });
      }
    } else if (tab === "income" && incomeRows.some((r) => !isMatch(r.material))) {
      const next = incomeRows.map((r) => (isMatch(r.material) ? r : makeIncomeRow()));
      setIncomeRows(next);
      if (next.every((r) => !r.material && !r.supplier && !r.quantity && !r.unit_price)) {
        clearDraft("sheet_income");
        setRestoredNotice(false);
      } else {
        saveDraft("sheet_income", { header: incomeDoc, rows: next });
      }
    }
  }, [categoryFilter, tab, matList]);

  useEffect(() => {
    setRestoredNotice(hasDraft(activeDraftKey));
    setError("");
  }, [activeDraftKey]);

  useEffect(() => {
    if (!sysSettings || isAnyOpened || skipDraftResetRef.current) return;
    if (!hasDraft("sheet_income")) setIncomeDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_payment")) setPaymentDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_extra")) setExtraDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_revenue")) setRevenueDoc((d) => ({ ...d, currency: effectiveCurrency, exchange_rate: effectiveRate }));
    if (!hasDraft("sheet_house")) setHouseRows((rows) => rows.map((r) => ({ ...r, currency: effectiveCurrency, exchange_rate: effectiveRate })));
    if (!hasDraft("sheet_house_pay")) setHousePayRows((rows) => rows.map((r) => ({ ...r, currency: effectiveCurrency, exchange_rate: effectiveRate })));
    if (!hasDraft("sheet_allowance")) setAllowanceRows((rows) => rows.map((r) => ({ ...r, currency: effectiveCurrency, exchange_rate: effectiveRate })));
  }, [sysSettings, effectiveCurrency, effectiveRate, isAnyOpened]);

  const prevPreferredProjectRef = useRef(preferredProjectId);
  useEffect(() => {
    if (!preferredProjectId || isAnyOpened || skipDraftResetRef.current) return;
    const prevProj = prevPreferredProjectRef.current;
    prevPreferredProjectRef.current = preferredProjectId;
    const fillHeader = <H extends { project: string }>(key: string, setter: React.Dispatch<React.SetStateAction<H>>) => {
      if (!hasDraft(key)) {
        setter((d) => (!d.project || d.project === prevProj ? { ...d, project: preferredProjectId } : d));
      }
    };
    fillHeader("sheet_income", setIncomeDoc);
    fillHeader("sheet_expense", setExpenseDoc);
    fillHeader("sheet_payment", setPaymentDoc);
    fillHeader("sheet_payroll", setPayrollDoc);
    fillHeader("sheet_extra", setExtraDoc);
    fillHeader("sheet_revenue", setRevenueDoc);
    if (!hasDraft("sheet_transfer")) {
      setTransferDoc((d) => (!d.from_project || d.from_project === prevProj ? { ...d, from_project: preferredProjectId } : d));
    }
    if (!hasDraft("sheet_house")) {
      setHouseRows((r) => r.map((row) => (!row.project || row.project === prevProj ? { ...row, project: preferredProjectId } : row)));
    }
    if (!hasDraft("sheet_allowance")) {
      setAllowanceRows((r) => r.map((row) => (!row.project || row.project === prevProj ? { ...row, project: preferredProjectId } : row)));
    }
  }, [preferredProjectId]);

  const prevPayrollProjectRef = useRef(payrollDoc.project);
  useEffect(() => {
    if (payrollDoc.project === prevPayrollProjectRef.current) return;
    prevPayrollProjectRef.current = payrollDoc.project;
    if (isAnyOpened || skipDraftResetRef.current) return;
    setPayrollRows((rows) => {
      if (!rows.some((r) => r.brigade)) return rows;
      const next = rows.map((r) => (r.brigade ? { ...r, brigade: "", worker_or_brigade_name: "" } : r));
      if (hasDraft("sheet_payroll")) saveDraft("sheet_payroll", { header: payrollDoc, rows: next });
      return next;
    });
  }, [payrollDoc.project]);

  const docMirrorRef = useRef<Record<string, { header: unknown; rows: unknown[] }>>({});
  const makeDocOps = <H extends object, R extends object>(
    draftKey: string,
    header: H,
    rows: R[],
    setHeader: React.Dispatch<React.SetStateAction<H>>,
    setRows: React.Dispatch<React.SetStateAction<R[]>>,
    makeBlankHeader: () => H,
    makeBlankRow: () => R
  ): DocOps<H, R> => {
    docMirrorRef.current[draftKey] = { header, rows };
    return {
      updateHeader: (patch) => {
        const cur = docMirrorRef.current[draftKey] as { header: H; rows: R[] };
        const nextHeader = { ...cur.header, ...patch };
        cur.header = nextHeader;
        setHeader(nextHeader);
        if (!isAnyOpened) saveDraft(draftKey, { header: nextHeader, rows: cur.rows });
      },
      updateRow: (idx, patch) => {
        const cur = docMirrorRef.current[draftKey] as { header: H; rows: R[] };
        const nextRows = cur.rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
        cur.rows = nextRows;
        setRows(nextRows);
        if (!isAnyOpened) saveDraft(draftKey, { header: cur.header, rows: nextRows });
      },
      addRows: (count = 1) => {
        const cur = docMirrorRef.current[draftKey] as { header: H; rows: R[] };
        const nextRows = [...cur.rows, ...Array.from({ length: count }, () => makeBlankRow())];
        cur.rows = nextRows;
        setRows(nextRows);
        if (!isAnyOpened) saveDraft(draftKey, { header: cur.header, rows: nextRows });
      },
      duplicateRow: (idx) => {
        const cur = docMirrorRef.current[draftKey] as { header: H; rows: R[] };
        const appendOnly = Boolean(openedGroup && openedGroup.status === "POSTED" && !canEditExisting);
        const nextRows = appendOnly
          ? [...cur.rows, { ...cur.rows[idx] }]
          : [...cur.rows.slice(0, idx + 1), { ...cur.rows[idx] }, ...cur.rows.slice(idx + 1)];
        cur.rows = nextRows;
        setRows(nextRows);
        if (!isAnyOpened) saveDraft(draftKey, { header: cur.header, rows: nextRows });
      },
      removeRow: (idx) => {
        const cur = docMirrorRef.current[draftKey] as { header: H; rows: R[] };
        if (cur.rows.length <= 1) return;
        const nextRows = cur.rows.filter((_, i) => i !== idx);
        cur.rows = nextRows;
        setRows(nextRows);
        if (!isAnyOpened) saveDraft(draftKey, { header: cur.header, rows: nextRows });
      },
      clear: () => {
        if (!isAnyOpened) clearDraft(draftKey);
        setRestoredNotice(false);
        const h = makeBlankHeader();
        const r = [makeBlankRow()];
        docMirrorRef.current[draftKey] = { header: h, rows: r };
        setHeader(h);
        setRows(r);
      },
    };
  };

  const sheetMirrorRef = useRef<Record<string, unknown[]>>({});
  const makeSheetOps = <T extends object>(
    draftKey: string,
    rows: T[],
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    makeBlank: () => T
  ): SheetOps<T> => {
    sheetMirrorRef.current[draftKey] = rows;
    return {
      updateRow: (idx, patch) => {
        const cur = sheetMirrorRef.current[draftKey] as T[];
        const next = cur.map((r, i) => (i === idx ? { ...r, ...patch } : r));
        sheetMirrorRef.current[draftKey] = next;
        setter(next);
        if (!isAnyOpened) saveDraft(draftKey, { rows: next });
      },
      addRows: (count = 1) => {
        const cur = sheetMirrorRef.current[draftKey] as T[];
        const last = (cur[cur.length - 1] ?? makeBlank()) as Record<string, unknown>;
        const extra: T[] = Array.from({ length: count }, () => {
          const base = makeBlank() as Record<string, unknown>;
          for (const key of ["project", "date", "currency", "exchange_rate", "payment_method"]) {
            if (key in last && key in base) base[key] = last[key];
          }
          return base as T;
        });
        const next = [...cur, ...extra];
        sheetMirrorRef.current[draftKey] = next;
        setter(next);
        if (!isAnyOpened) saveDraft(draftKey, { rows: next });
      },
      duplicateRow: (idx) => {
        const cur = sheetMirrorRef.current[draftKey] as T[];
        const appendOnly = Boolean(openedGroup && openedGroup.status === "POSTED" && !canEditExisting);
        const next = appendOnly
          ? [...cur, { ...cur[idx] }]
          : [...cur.slice(0, idx + 1), { ...cur[idx] }, ...cur.slice(idx + 1)];
        sheetMirrorRef.current[draftKey] = next;
        setter(next);
        if (!isAnyOpened) saveDraft(draftKey, { rows: next });
      },
      removeRow: (idx) => {
        const cur = sheetMirrorRef.current[draftKey] as T[];
        if (cur.length <= 1) return;
        const next = cur.filter((_, i) => i !== idx);
        sheetMirrorRef.current[draftKey] = next;
        setter(next);
        if (!isAnyOpened) saveDraft(draftKey, { rows: next });
      },
      clear: () => {
        if (!isAnyOpened) clearDraft(draftKey);
        setRestoredNotice(false);
        const blank = [makeBlank()];
        sheetMirrorRef.current[draftKey] = blank;
        setter(blank);
      },
    };
  };

  const incOps = makeDocOps("sheet_income", incomeDoc, incomeRows, setIncomeDoc, setIncomeRows, makeIncomeDoc, makeIncomeRow);
  const expOps = makeDocOps("sheet_expense", expenseDoc, expenseRows, setExpenseDoc, setExpenseRows, makeExpenseDoc, makeExpenseRow);
  const trOps = makeDocOps("sheet_transfer", transferDoc, transferRows, setTransferDoc, setTransferRows, makeTransferDoc, makeTransferRow);
  const payOps = makeDocOps("sheet_payment", paymentDoc, paymentRows, setPaymentDoc, setPaymentRows, () => makeCurrencyDoc("BANK_TRANSFER"), makePaymentRow);
  const prOps = makeDocOps("sheet_payroll", payrollDoc, payrollRows, setPayrollDoc, setPayrollRows, makePayrollDoc, makePayrollRow);
  const extOps = makeDocOps("sheet_extra", extraDoc, extraRows, setExtraDoc, setExtraRows, () => makeCurrencyDoc("CASH"), makeExtraRow);
  const revOps = makeDocOps("sheet_revenue", revenueDoc, revenueRows, setRevenueDoc, setRevenueRows, () => makeCurrencyDoc("CASH"), makeRevenueRow);

  const hpOps = makeSheetOps("sheet_house", houseRows, setHouseRows, makeHouseRow);
  const hppOps = makeSheetOps("sheet_house_pay", housePayRows, setHousePayRows, makeHousePayRow);
  const aaOps = makeSheetOps("sheet_allowance", allowanceRows, setAllowanceRows, makeAllowanceRow);

  const currentStockLookup = (projectIdStr: string, materialIdStr: string): ProjectStock | undefined => {
    if (!projectIdStr || !materialIdStr || !stocks) return undefined;
    return stocks.find((s) => s.project === Number(projectIdStr) && s.material === Number(materialIdStr));
  };

  const submitAtomicDoc: SubmitAtomicDocFn = async ({
    endpoint,
    rows,
    isTouched,
    validate,
    buildPayload,
    clearFn,
    successNoun,
  }) => {
    setError("");
    if (rows.length === 0) {
      setError("Kamida bitta qator bo'lishi kerak.");
      return;
    }
    const active = rows.filter(isTouched);
    const toProcess = active.length > 0 ? active : [rows[0]];
    const msg = validate(toProcess);
    if (msg) {
      setError(msg);
      return;
    }

    if (openedDocGroupId !== null && openedGroup) {
      if (openedGroup.is_cancelled) {
        setError("Bekor qilingan hujjatni tahrirlab bo'lmaydi. 'Asosida yaratish' tugmasini bosing.");
        return;
      }
      const fullPayload = buildPayload(toProcess) as { items: Record<string, unknown>[]; [k: string]: unknown };
      const { items, ...headerFields } = fullPayload;
      const syncHeader = {
        ...headerFields,
        project: headerFields.project ?? headerFields.from_project,
        secondary_project: headerFields.to_project,
      };
      setSaving(true);
      try {
        if (openedGroup.status === "DRAFT") {
          const res = await apiClient.post<DocumentGroup>(`/warehouse/documents/${openedDocGroupId}/sync/`, {
            date: headerFields.date ?? openedGroup.date,
            header_payload: syncHeader,
            rows_payload: items,
          });
          addToast("success", `Qoralama ${res.data.doc_number} o'tkazildi!`);
          queryClient.invalidateQueries();
          goToList();
        } else {
          const existingCount = openedGroup.children?.length ?? openedGroup.rows_payload?.length ?? 0;
          const extraItems = items.slice(existingCount);
          if (!canEditExisting) {
            if (extraItems.length === 0) {
              setError(
                "Mavjud qatorlarni tahrirlash hozircha cheklangan (Sozlanmalarda ruxsat yo'q); '+ Qator' bilan yangi qator qo'shing."
              );
              return;
            }
            const res = await apiClient.post<DocumentGroup>(`/warehouse/documents/${openedDocGroupId}/sync/`, {
              date: headerFields.date ?? openedGroup.date,
              header_payload: syncHeader,
              extra_rows: extraItems,
            });
            addToast("success", `${res.data.doc_number} hujjatiga +${extraItems.length} ta qator qo'shildi!`);
          } else {
            const res = await apiClient.post<DocumentGroup>(`/warehouse/documents/${openedDocGroupId}/sync/`, {
              date: headerFields.date ?? openedGroup.date,
              header_payload: syncHeader,
              rows_payload: items,
            });
            addToast("success", `Hujjat ${res.data.doc_number} (${items.length} qator) saqlandi!`);
          }
          queryClient.invalidateQueries();
          goToList();
        }
      } catch (err) {
        setError(extractErrorMessage(err));
      } finally {
        setSaving(false);
      }
      return;
    }

    if (openedDocId !== null) {
      if (openedDoc?.is_cancelled) {
        setError("Bekor qilingan hujjatni tahrirlab bo'lmaydi. 'Asosida yaratish' tugmasini bosing.");
        return;
      }
      const fullPayload = buildPayload(toProcess) as { items: Record<string, unknown>[]; [k: string]: unknown };
      const { items, ...headerFields } = fullPayload;
      if (!canEditExisting && items.length <= 1) {
        setError("Mavjud 1-qatorni tahrirlash hozircha cheklangan (Sozlanmalarda ruxsat yo'q); jadvalda yangi qator qo'shish uchun '+ Qator' tugmasini bosing.");
        return;
      }
      setSaving(true);
      try {
        let restPaid = 0;
        let headerForExtra: Record<string, unknown> = headerFields;
        if (activeViewKey === "income") {
          const paidTotal = Number(incomeDoc.paid_amount_uzs || 0);
          const extraItems = items.slice(1);
          const row1Uzs = calcRowUzs(
            incomeRows[0]?.quantity || "0",
            incomeRows[0]?.unit_price || "0",
            incomeDoc.currency,
            incomeDoc.exchange_rate
          );
          const row1Paid = extraItems.length > 0 ? Math.min(paidTotal, row1Uzs) : paidTotal;
          restPaid = Math.max(0, Math.round((paidTotal - row1Paid) * 100) / 100);
          if (canEditExisting) {
            const item0 = { ...items[0] };
            if (!("input_unit" in item0)) {
              item0.input_unit = "";
              item0.input_quantity = null;
              item0.input_unit_price = null;
            }
            await apiClient.patch(`${docEndpoint}${openedDocId}/`, {
              ...headerFields,
              paid_amount_uzs: String(row1Paid.toFixed(2)),
              ...item0,
            });
          }
          headerForExtra = { ...headerFields, paid_amount_uzs: String(restPaid.toFixed(2)) };
        } else if (canEditExisting) {
          const item0 = { ...items[0] };
          if ((activeViewKey === "expense" || activeViewKey === "transfer") && !("input_unit" in item0)) {
            item0.input_unit = "";
            item0.input_quantity = null;
          }
          await apiClient.patch(`${docEndpoint}${openedDocId}/`, { ...headerFields, ...item0 });
        }

        const extraItems = items.slice(1);
        if (extraItems.length > 0) {
          await apiClient.post(endpoint, { ...headerForExtra, items: extraItems });
        }

        const summary =
          canEditExisting && extraItems.length > 0
            ? `Hujjat #${openedDocId} yangilandi va +${extraItems.length} ta yangi qator qo'shildi!`
            : canEditExisting
            ? `Hujjat #${openedDocId} saqlandi!`
            : `+${extraItems.length} ta yangi ${successNoun} saqlandi!`;
        addToast("success", summary);
        queryClient.invalidateQueries();
        goToList();
      } catch (err) {
        setError(extractErrorMessage(err));
      } finally {
        setSaving(false);
      }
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
  };

  const hydrateFromRows = (rawDocsInput: Record<string, unknown>[], groupHeader: Record<string, unknown> | null, isCopy: boolean) => {
    const rawDocs = rawDocsInput.length > 0 ? rawDocsInput : [{}];
    const doc = rawDocs[0] ?? groupHeader ?? {};
    const docDate = isCopy ? todayISO() : String((groupHeader?.date ?? doc.date) || todayISO());
    const s = (obj: Record<string, unknown>, k: string) => (obj[k] == null ? "" : String(obj[k]));
    const hdr = groupHeader ?? doc;
    if (activeViewKey === "income") {
      setIncomeDoc({
        project: s(hdr, "project") || s(doc, "project"),
        date: docDate,
        currency: ((hdr.currency ?? doc.currency) as Currency) || effectiveCurrency,
        exchange_rate: s(hdr, "exchange_rate") || s(doc, "exchange_rate") || effectiveRate,
        paid_amount_uzs: isCopy ? "0" : String(hdr.paid_amount_uzs ?? doc.paid_amount_uzs ?? doc.total_paid_uzs ?? "0"),
        payment_method: ((hdr.payment_method ?? doc.payment_method) as PaymentMethod) || "BANK_TRANSFER",
        notes: s(hdr, "notes") || s(doc, "notes"),
      });
      setIncomeRows(
        rawDocs.map((r) => ({
          material: s(r, "material"),
          supplier: s(r, "supplier"),
          input_unit: s(r, "input_unit"),
          quantity: s(r, "input_quantity") || s(r, "quantity"),
          secondary_quantity: s(r, "secondary_quantity"),
          size_spec: s(r, "size_spec"),
          unit_price: s(r, "input_unit_price") || s(r, "unit_price"),
          invoice_number: isCopy ? "" : s(r, "invoice_number"),
        }))
      );
    } else if (activeViewKey === "expense") {
      setExpenseDoc({ project: s(hdr, "project") || s(doc, "project"), date: docDate, notes: s(hdr, "notes") || s(doc, "notes") });
      setExpenseRows(
        rawDocs.map((r) => ({
          material: s(r, "material"),
          input_unit: s(r, "input_unit"),
          quantity: s(r, "input_quantity") || s(r, "quantity"),
          secondary_quantity: s(r, "secondary_quantity"),
          block_or_floor: s(r, "block_or_floor"),
        }))
      );
    } else if (activeViewKey === "transfer") {
      setTransferDoc({
        from_project: s(hdr, "from_project") || s(hdr, "project") || s(doc, "from_project"),
        to_project: s(hdr, "to_project") || s(hdr, "secondary_project") || s(doc, "to_project"),
        date: docDate,
        notes: s(hdr, "notes") || s(doc, "notes"),
      });
      setTransferRows(
        rawDocs.map((r) => ({
          material: s(r, "material"),
          input_unit: s(r, "input_unit"),
          quantity: s(r, "input_quantity") || s(r, "quantity"),
          secondary_quantity: s(r, "secondary_quantity"),
        }))
      );
    } else if (activeViewKey === "payment") {
      setPaymentDoc({
        project: s(hdr, "project") || s(doc, "project"),
        date: docDate,
        currency: ((hdr.currency ?? doc.currency) as Currency) || effectiveCurrency,
        exchange_rate: s(hdr, "exchange_rate") || s(doc, "exchange_rate") || effectiveRate,
        payment_method: ((hdr.payment_method ?? doc.payment_method) as PaymentMethod) || "BANK_TRANSFER",
        notes: s(hdr, "notes") || s(doc, "notes"),
      });
      setPaymentRows(rawDocs.map((r) => ({ supplier: s(r, "supplier"), category: s(r, "category"), amount: s(r, "amount") })));
    } else if (activeViewKey === "payroll:payroll") {
      setPayrollDoc({
        project: s(hdr, "project") || s(doc, "project"),
        date: docDate,
        payment_method: ((hdr.payment_method ?? doc.payment_method) as PaymentMethod) || "CASH",
        notes: s(hdr, "notes") || s(doc, "notes"),
      });
      setPayrollRows(
        rawDocs.map((r) => ({
          brigade: s(r, "brigade"),
          worker_or_brigade_name: s(r, "worker_or_brigade_name"),
          work_description: s(r, "work_description"),
          accrued_amount_uzs: s(r, "accrued_amount_uzs"),
          paid_amount_uzs: s(r, "paid_amount_uzs"),
        }))
      );
    } else if (activeViewKey === "payroll:extra") {
      setExtraDoc({
        project: s(hdr, "project") || s(doc, "project"),
        date: docDate,
        currency: ((hdr.currency ?? doc.currency) as Currency) || effectiveCurrency,
        exchange_rate: s(hdr, "exchange_rate") || s(doc, "exchange_rate") || effectiveRate,
        payment_method: ((hdr.payment_method ?? doc.payment_method) as PaymentMethod) || "CASH",
        notes: s(hdr, "notes") || s(doc, "notes"),
      });
      setExtraRows(
        rawDocs.map((r) => ({ expense_category: s(r, "category") || "EXTRA", title: s(r, "title"), amount: s(r, "amount") }))
      );
    } else if (activeViewKey === "houses:house_purchase") {
      setHouseRows(
        rawDocs.map((r) => ({
          project: s(r, "project") || s(hdr, "project"),
          owner_name: s(r, "owner_name"),
          owner_phone: s(r, "owner_phone"),
          house_address: s(r, "house_address"),
          cadastral_number: s(r, "cadastral_number"),
          agreed_price: s(r, "agreed_price"),
          currency: (r.currency as Currency) || effectiveCurrency,
          exchange_rate: s(r, "exchange_rate") || effectiveRate,
          paid_amount_uzs: isCopy ? "0" : s(r, "paid_amount_uzs") || "0",
          payment_method: (r.payment_method as PaymentMethod) || "CASH",
          date: isCopy ? todayISO() : s(r, "date") || docDate,
          notes: s(r, "notes"),
        }))
      );
    } else if (activeViewKey === "houses:house_payment") {
      setHousePayRows(
        rawDocs.map((r) => ({
          house_purchase: s(r, "house_purchase"),
          amount: s(r, "amount"),
          currency: (r.currency as Currency) || effectiveCurrency,
          exchange_rate: s(r, "exchange_rate") || effectiveRate,
          payment_method: (r.payment_method as PaymentMethod) || "CASH",
          date: isCopy ? todayISO() : s(r, "date") || docDate,
          notes: s(r, "notes"),
        }))
      );
    } else if (activeViewKey === "rent") {
      setAllowanceRows(
        rawDocs.map((r) => ({
          project: s(r, "project") || s(hdr, "project"),
          house_purchase: s(r, "house_purchase"),
          recipient_name: s(r, "recipient_name"),
          recipient_phone: s(r, "recipient_phone"),
          period_month: isCopy ? todayISO().slice(0, 7) : s(r, "period_month") || todayISO().slice(0, 7),
          amount: s(r, "amount"),
          currency: (r.currency as Currency) || effectiveCurrency,
          exchange_rate: s(r, "exchange_rate") || effectiveRate,
          payment_method: (r.payment_method as PaymentMethod) || "CASH",
          date: isCopy ? todayISO() : s(r, "date") || docDate,
          notes: s(r, "notes"),
        }))
      );
    } else if (activeViewKey === "revenue") {
      setRevenueDoc({
        project: s(hdr, "project") || s(doc, "project"),
        date: docDate,
        currency: ((hdr.currency ?? doc.currency) as Currency) || effectiveCurrency,
        exchange_rate: s(hdr, "exchange_rate") || s(doc, "exchange_rate") || effectiveRate,
        payment_method: ((hdr.payment_method ?? doc.payment_method) as PaymentMethod) || "CASH",
        notes: s(hdr, "notes") || s(doc, "notes"),
      });
      setRevenueRows(
        rawDocs.map((r) => ({
          source_type: s(r, "source_type") || "APARTMENT_SALE",
          payer_name: s(r, "payer_name"),
          apartment_info: s(r, "apartment_info"),
          amount: s(r, "amount"),
        }))
      );
    }
  };

  const hydrateFromDoc = (doc: Record<string, unknown>, isCopy: boolean) => hydrateFromRows([doc], null, isCopy);

  const handleCopyAsNew = (doc: Record<string, unknown>) => {
    skipDraftResetRef.current = true;
    hydrateFromDoc(doc, true);
    goToNewForm();
  };

  const handleCopyGroupAsNew = (grp: DocumentGroup) => {
    skipDraftResetRef.current = true;
    const rows = grp.children && grp.children.length > 0 ? grp.children : grp.rows_payload;
    hydrateFromRows(
      rows,
      { ...grp.header_payload, project: grp.project, secondary_project: grp.secondary_project, date: grp.date, notes: grp.notes },
      true
    );
    goToNewForm();
  };

  const buildCurrentDraftPayload = (): { date: string; header: Record<string, unknown>; rows: Record<string, unknown>[] } | null => {
    if (activeViewKey === "income") return { date: incomeDoc.date, header: { ...incomeDoc }, rows: incomeRows.map((r) => ({ ...r })) };
    if (activeViewKey === "expense") return { date: expenseDoc.date, header: { ...expenseDoc }, rows: expenseRows.map((r) => ({ ...r })) };
    if (activeViewKey === "transfer") return { date: transferDoc.date, header: { ...transferDoc, project: transferDoc.from_project, secondary_project: transferDoc.to_project }, rows: transferRows.map((r) => ({ ...r })) };
    if (activeViewKey === "payment") return { date: paymentDoc.date, header: { ...paymentDoc }, rows: paymentRows.map((r) => ({ ...r })) };
    if (activeViewKey === "payroll:payroll") return { date: payrollDoc.date, header: { ...payrollDoc }, rows: payrollRows.map((r) => ({ ...r })) };
    if (activeViewKey === "payroll:extra") return { date: extraDoc.date, header: { ...extraDoc }, rows: extraRows.map((r) => ({ ...r, category: r.expense_category })) };
    if (activeViewKey === "houses:house_purchase") return { date: houseRows[0]?.date || todayISO(), header: { project: houseRows[0]?.project, date: houseRows[0]?.date || todayISO() }, rows: houseRows.map((r) => ({ ...r })) };
    if (activeViewKey === "houses:house_payment") {
      const h = houseList.find((x) => String(x.id) === housePayRows[0]?.house_purchase);
      return { date: housePayRows[0]?.date || todayISO(), header: { project: h?.project, date: housePayRows[0]?.date || todayISO() }, rows: housePayRows.map((r) => ({ ...r })) };
    }
    if (activeViewKey === "rent") return { date: allowanceRows[0]?.date || todayISO(), header: { project: allowanceRows[0]?.project, date: allowanceRows[0]?.date || todayISO() }, rows: allowanceRows.map((r) => ({ ...r })) };
    if (activeViewKey === "revenue") return { date: revenueDoc.date, header: { ...revenueDoc }, rows: revenueRows.map((r) => ({ ...r })) };
    return null;
  };

  const handleSaveServerDraft = async () => {
    if (!currentDocType) return;
    const built = buildCurrentDraftPayload();
    if (!built) return;
    setError("");
    setSaving(true);
    try {
      const cleanRows = built.rows.map((r) => {
        const copy = { ...r };
        if (copy.quantity && !copy.input_unit && "material" in copy) {
          copy.input_quantity = copy.quantity;
        }
        return copy;
      });
      if (openedDocGroupId !== null && openedGroup?.status === "DRAFT") {
        await apiClient.patch(`/warehouse/documents/${openedDocGroupId}/`, {
          doc_type: currentDocType,
          date: built.date,
          header_payload: built.header,
          rows_payload: cleanRows,
        });
        addToast("success", `Qoralama ${openedGroup.doc_number} yangilandi!`);
      } else {
        const res = await apiClient.post<DocumentGroup>("/warehouse/documents/", {
          doc_type: currentDocType,
          date: built.date,
          header_payload: built.header,
          rows_payload: cleanRows,
        });
        clearDraft(activeDraftKey);
        setRestoredNotice(false);
        addToast("success", `Qoralama saqlandi: ${res.data.doc_number}`);
        goToGroupDoc(res.data.id);
      }
      queryClient.invalidateQueries();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handlePrintCurrent = () => {
    const projectNameById = (idStr: string) => projects.find((p) => String(p.id) === idStr)?.name ?? "-";
    const matNameById = (idStr: string) => matList.find((m) => String(m.id) === idStr)?.name ?? "-";
    const supNameById = (idStr: string) => suppliers.find((s) => String(s.id) === idStr)?.name ?? "-";
    const docNum = openedGroup?.doc_number || (openedDoc?.doc_number ? String(openedDoc.doc_number) : `YANGI-${openedDocId ?? ""}`);
    const statusLabel = openedGroup ? (openedGroup.status === "DRAFT" ? "Qoralama" : "O'tkazilgan") : "O'tkazilgan";
    const base = {
      docNumber: docNum,
      statusLabel,
      companyName: sysSettings?.company_name,
      companyInn: sysSettings?.company_inn,
      companyPhone: sysSettings?.company_phone,
      createdByName: String(openedGroup?.created_by_name ?? openedDoc?.created_by_name ?? user?.full_name ?? user?.username ?? ""),
    };
    if (activeViewKey === "income") {
      setPrintPayload({
        ...base,
        title: "Kirim yuk xati (Nakladnoy M-4)",
        date: incomeDoc.date,
        projectName: projectNameById(incomeDoc.project),
        notes: incomeDoc.notes,
        headers: ["Material", "Yetkazib beruvchi", "Miqdor", "Birlik narx", "Jami (UZS)"],
        rows: incomeRows
          .filter((r) => r.material)
          .map((r) => {
            const u = r.input_unit || matList.find((m) => String(m.id) === r.material)?.unit || "";
            return [
              matNameById(r.material),
              supNameById(r.supplier),
              `${r.quantity} ${u}`.trim(),
              `${r.unit_price} ${incomeDoc.currency}`,
              Math.round(calcRowUzs(r.quantity, r.unit_price, incomeDoc.currency, incomeDoc.exchange_rate)).toLocaleString("ru-RU"),
            ];
          }),
        totalLabel: "HUJJAT JAMI:",
        totalAmount: incTotalSum,
      });
    } else if (activeViewKey === "expense") {
      setPrintPayload({
        ...base,
        title: "Material sarfi dalolatnomasi (M-11)",
        date: expenseDoc.date,
        projectName: projectNameById(expenseDoc.project),
        notes: expenseDoc.notes,
        headers: ["Material", "Miqdor", "Blok / Qavat"],
        rows: expenseRows.filter((r) => r.material).map((r) => {
          const u = r.input_unit || matList.find((m) => String(m.id) === r.material)?.unit || "";
          return [matNameById(r.material), `${r.quantity} ${u}`.trim(), r.block_or_floor || "-"];
        }),
      });
    } else if (activeViewKey === "transfer") {
      setPrintPayload({
        ...base,
        title: "Obyektlararo ko'chirish yuk xati",
        date: transferDoc.date,
        projectName: `${projectNameById(transferDoc.from_project)} -> ${projectNameById(transferDoc.to_project)}`,
        notes: transferDoc.notes,
        headers: ["Material", "Miqdor"],
        rows: transferRows.filter((r) => r.material).map((r) => {
          const u = r.input_unit || matList.find((m) => String(m.id) === r.material)?.unit || "";
          return [matNameById(r.material), `${r.quantity} ${u}`.trim()];
        }),
      });
    } else if (activeViewKey === "payment") {
      setPrintPayload({
        ...base,
        title: "Yetkazib beruvchiga to'lov orderi (RKO)",
        date: paymentDoc.date,
        projectName: projectNameById(paymentDoc.project),
        notes: paymentDoc.notes,
        headers: ["Yetkazib beruvchi", "Kategoriya", "Summa"],
        rows: paymentRows.filter((r) => r.supplier).map((r) => [supNameById(r.supplier), r.category, `${r.amount} ${paymentDoc.currency}`]),
        totalAmount: payTotalSum,
      });
    } else if (activeViewKey === "payroll:payroll") {
      setPrintPayload({
        ...base,
        title: "Ish haqi to'lov vedomosti",
        date: payrollDoc.date,
        projectName: projectNameById(payrollDoc.project),
        notes: payrollDoc.notes,
        headers: ["Brigada / Ishchi", "Ish tavsifi", "Hisoblangan", "Berilgan"],
        rows: payrollRows.filter((r) => r.brigade || r.worker_or_brigade_name).map((r) => [r.worker_or_brigade_name || "-", r.work_description || "-", r.accrued_amount_uzs || "0", r.paid_amount_uzs || "0"]),
        totalAmount: prPaidSum,
      });
    } else if (activeViewKey === "payroll:extra") {
      setPrintPayload({
        ...base,
        title: "Chiqim kassa orderi (RKO)",
        date: extraDoc.date,
        projectName: projectNameById(extraDoc.project),
        notes: extraDoc.notes,
        headers: ["Xarajat turi", "Nomi", "Summa"],
        rows: extraRows.filter((r) => r.title).map((r) => [r.expense_category, r.title, `${r.amount} ${extraDoc.currency}`]),
        totalAmount: extTotalSum,
      });
    } else if (activeViewKey === "houses:house_purchase") {
      const tot = houseRows.reduce((acc, r) => acc + calcUzs(r.agreed_price, r.currency, r.exchange_rate), 0);
      setPrintPayload({
        ...base,
        title: "Sotib olingan uylar ro'yxati",
        date: houseRows[0]?.date || todayISO(),
        projectName: projectNameById(houseRows[0]?.project || ""),
        notes: houseRows[0]?.notes,
        headers: ["Uy egasi", "Manzil", "Kelishilgan", "To'landi"],
        rows: houseRows.filter((r) => r.owner_name).map((r) => [r.owner_name, r.house_address, `${r.agreed_price} ${r.currency}`, r.paid_amount_uzs || "0"]),
        totalAmount: tot,
      });
    } else if (activeViewKey === "houses:house_payment") {
      const tot = housePayRows.reduce((acc, r) => acc + calcUzs(r.amount, r.currency, r.exchange_rate), 0);
      setPrintPayload({
        ...base,
        title: "Uy to'lovlari",
        date: housePayRows[0]?.date || todayISO(),
        projectName: "-",
        notes: housePayRows[0]?.notes,
        headers: ["Uy №", "Summa", "Usul", "Izoh"],
        rows: housePayRows.filter((r) => r.house_purchase).map((r) => [houseList.find((h) => String(h.id) === r.house_purchase)?.owner_name || r.house_purchase, `${r.amount} ${r.currency}`, r.payment_method, r.notes || "-"]),
        totalAmount: tot,
      });
    } else if (activeViewKey === "rent") {
      const tot = allowanceRows.reduce((acc, r) => acc + calcUzs(r.amount, r.currency, r.exchange_rate), 0);
      setPrintPayload({
        ...base,
        title: "Kvartira puli (Ijara)",
        date: allowanceRows[0]?.date || todayISO(),
        projectName: projectNameById(allowanceRows[0]?.project || ""),
        notes: allowanceRows[0]?.notes,
        headers: ["Oluvchi", "Oy", "Summa", "Izoh"],
        rows: allowanceRows.filter((r) => r.recipient_name || r.house_purchase).map((r) => [r.recipient_name || "-", r.period_month || "-", `${r.amount} ${r.currency}`, r.notes || "-"]),
        totalAmount: tot,
      });
    } else {
      setPrintPayload({
        ...base,
        title: "Kirim kassa orderi (PKO)",
        date: revenueDoc.date,
        projectName: projectNameById(revenueDoc.project),
        notes: revenueDoc.notes,
        headers: ["Manba", "To'lovchi", "Kvartira", "Summa"],
        rows: revenueRows.filter((r) => r.payer_name).map((r) => [r.source_type, r.payer_name, r.apartment_info || "-", `${r.amount} ${revenueDoc.currency}`]),
        totalAmount: revTotalSum,
      });
    }
  };

  useEffect(() => {
    if (openedDocGroupId !== null && openedGroup) {
      const k = `group:${openedDocGroupId}:${openedGroup.status}:${openedGroup.rows_count}:${openedGroup.children?.length ?? 0}:${openedGroup.total_sum_uzs ?? ""}:${openedGroup.date}`;
      if (hydratedDocKeyRef.current !== k) {
        hydratedDocKeyRef.current = k;
        const rows = openedGroup.children && openedGroup.children.length > 0 ? openedGroup.children : openedGroup.rows_payload;
        hydrateFromRows(
          rows,
          {
            ...openedGroup.header_payload,
            project: openedGroup.project ?? openedGroup.header_payload?.project,
            secondary_project: openedGroup.secondary_project ?? openedGroup.header_payload?.secondary_project,
            date: openedGroup.date,
            notes: openedGroup.notes,
          },
          false
        );
        setError("");
      }
    } else if (openedDocId !== null && openedDoc) {
      if (openedDoc.doc_group) {
        const p: Record<string, string> = { tab, doc_group: String(openedDoc.doc_group) };
        if (tab === "payroll") p.payroll_mode = payrollMode;
        if (tab === "houses") p.sub = housingSub;
        setSearchParams(p, { replace: true });
        return;
      }
      const k = `${activeViewKey}:${openedDocId}:${String(openedDoc.updated_at ?? "")}`;
      if (hydratedDocKeyRef.current !== k) {
        hydratedDocKeyRef.current = k;
        hydrateFromDoc(openedDoc, false);
        setError("");
      }
    }
    if (prevOpenedDocIdRef.current !== null && !isAnyOpened) {
      hydratedDocKeyRef.current = "";
      if (skipDraftResetRef.current) {
        skipDraftResetRef.current = false;
      } else {
        const incD = loadDocDraft("sheet_income", makeIncomeDoc, makeIncomeRow);
        setIncomeDoc(incD.header);
        setIncomeRows(incD.rows);
        const expD = loadDocDraft("sheet_expense", makeExpenseDoc, makeExpenseRow);
        setExpenseDoc(expD.header);
        setExpenseRows(expD.rows);
        const trD = loadDocDraft("sheet_transfer", makeTransferDoc, makeTransferRow);
        setTransferDoc(trD.header);
        setTransferRows(trD.rows);
        const payD = loadDocDraft("sheet_payment", () => makeCurrencyDoc("BANK_TRANSFER"), makePaymentRow);
        setPaymentDoc(payD.header);
        setPaymentRows(payD.rows);
        const prD = loadDocDraft("sheet_payroll", makePayrollDoc, makePayrollRow);
        setPayrollDoc(prD.header);
        setPayrollRows(prD.rows);
        const extD = loadDocDraft("sheet_extra", () => makeCurrencyDoc("CASH"), makeExtraRow);
        setExtraDoc(extD.header);
        setExtraRows(extD.rows);
        const revD = loadDocDraft("sheet_revenue", () => makeCurrencyDoc("CASH"), makeRevenueRow);
        setRevenueDoc(revD.header);
        setRevenueRows(revD.rows);
        setHouseRows(loadDocDraft("sheet_house", makeIncomeDoc, makeHouseRow).rows);
        setHousePayRows(loadDocDraft("sheet_house_pay", makeIncomeDoc, makeHousePayRow).rows);
        setAllowanceRows(loadDocDraft("sheet_allowance", makeIncomeDoc, makeAllowanceRow).rows);
      }
    }
    prevOpenedDocIdRef.current = openedDocGroupId ?? openedDocId;
  }, [openedDocId, openedDoc, openedDocGroupId, openedGroup, activeViewKey, isAnyOpened]);

  const readyIncome = incomeRows.filter((r) => r.material && r.supplier && Number(r.quantity) > 0 && r.unit_price !== "").length;
  const readyExpense = expenseRows.filter((r) => r.material && Number(r.quantity) > 0).length;
  const readyTransfer = transferRows.filter((r) => r.material && Number(r.quantity) > 0).length;
  const readyPayment = paymentRows.filter((r) => r.supplier && r.category && Number(r.amount) > 0).length;
  const readyPayroll = payrollRows.filter((r) => (r.brigade || r.worker_or_brigade_name) && (Number(r.accrued_amount_uzs) > 0 || Number(r.paid_amount_uzs) > 0)).length;
  const readyExtra = extraRows.filter((r) => r.title.trim() && Number(r.amount) > 0).length;
  const readyHouse = houseRows.filter((r) => r.project && r.owner_name.trim() && r.house_address.trim() && Number(r.agreed_price) > 0).length;
  const readyHousePay = housePayRows.filter((r) => r.house_purchase && Number(r.amount) > 0).length;
  const readyAllowance = allowanceRows.filter((r) => r.project && (r.recipient_name.trim() || r.house_purchase) && Number(r.amount) > 0).length;
  const readyRevenue = revenueRows.filter((r) => r.payer_name.trim() && Number(r.amount) > 0).length;

  const incTotalSum = useMemo(
    () =>
      incomeRows.reduce(
        (s, r) => s + calcRowUzs(r.quantity, r.unit_price, incomeDoc.currency, incomeDoc.exchange_rate),
        0
      ),
    [incomeRows, incomeDoc.currency, incomeDoc.exchange_rate]
  );
  const incPaidSum = Number(incomeDoc.paid_amount_uzs || 0);
  const payTotalSum = useMemo(
    () => paymentRows.reduce((s, r) => s + calcUzs(r.amount, paymentDoc.currency, paymentDoc.exchange_rate), 0),
    [paymentRows, paymentDoc.currency, paymentDoc.exchange_rate]
  );
  const prAccruedSum = useMemo(() => payrollRows.reduce((s, r) => s + Number(r.accrued_amount_uzs || 0), 0), [payrollRows]);
  const prPaidSum = useMemo(() => payrollRows.reduce((s, r) => s + Number(r.paid_amount_uzs || 0), 0), [payrollRows]);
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
            {viewMode === "form" && !isAnyOpened && categoryFilter && (
              <button
                type="button"
                onClick={() => goToNewForm(tab)}
                aria-label={`${categoryFilter} kategoriya filtrini tozalash`}
                className="min-h-[26px] px-2.5 py-1 rounded-[5px] border border-emerald-300 bg-emerald-50 text-[#107C41] text-[11.5px] font-semibold hover:bg-emerald-100"
              >
                Kategoriya: {categoryFilter} ×
              </button>
            )}
            {restoredNotice && viewMode === "form" && !isAnyOpened && (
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
                  viewMode === "form" && !isAnyOpened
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

      {viewMode === "list" && (
        <DeskRecentSheet
          tab={tab}
          payrollMode={payrollMode}
          housingSub={housingSub}
          onOpenDoc={goToDoc}
          onOpenGroupDoc={goToGroupDoc}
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
            ) : tab === "houses" ? (
              <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-white p-0.5" role="radiogroup" aria-label="Uylar jurnali">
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

      {viewMode === "form" && ((openedDocId !== null && openedDocLoading) || (openedDocGroupId !== null && openedGroupLoading)) && (
        <div className="surface-card p-6 text-center text-[13px] text-slate-600">
          Hujjat jadvalga yuklanmoqda...
        </div>
      )}

      {viewMode === "form" && ((openedDocId !== null && openedDocIsError) || (openedDocGroupId !== null && openedGroupIsError)) && (
        <div className="surface-card p-5 space-y-2 text-[13px] text-[#B91C1C]">
          <div>Hujjatni ochib bo&apos;lmadi: {extractErrorMessage(openedGroupError ?? openedDocError)}</div>
          <button type="button" onClick={() => goToList()} className="excel-btn-secondary text-[12px]">
            Ro&apos;yxatga qaytish
          </button>
        </div>
      )}

      {viewMode === "form" && currentDocType && !isAnyOpened && (
        <div className="surface-card px-3 py-1.5 bg-[#F8FAFC] flex flex-wrap items-center justify-start gap-1.5">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveServerDraft}
            className="excel-btn-secondary text-[12px]"
          >
            <FileDown className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
            <span>Qoralama saqlash</span>
          </button>
          <button
            type="button"
            onClick={handlePrintCurrent}
            className="excel-btn-secondary text-[12px]"
          >
            <Printer className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
            <span>Chop etish</span>
          </button>
        </div>
      )}

      {viewMode === "form" && openedDocGroupId !== null && openedGroup && (
        <div className="surface-card px-3.5 py-2 bg-[#ECFDF5]/60 border-[#107C41]/30 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#0B5C2F] font-mono">{openedGroup.doc_number}</span>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                openedGroup.is_cancelled
                  ? "bg-red-50 text-[#B91C1C] border border-red-200"
                  : openedGroup.status === "DRAFT"
                  ? "bg-amber-50 text-amber-900 border border-amber-300"
                  : "bg-emerald-50 text-[#107C41] border border-emerald-200"
              }`}
            >
              {openedGroup.is_cancelled
                ? "Bekor qilingan"
                : openedGroup.status === "DRAFT"
                ? "Qoralama"
                : `O'tkazilgan (${openedGroup.rows_count} qator)`}
            </span>
            <span className="text-slate-600">
              Kiritdi: <strong>{openedGroup.created_by_name || "-"}</strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {openedGroup.status === "DRAFT" && !openedGroup.is_cancelled && (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveServerDraft}
                  className="excel-btn-secondary text-[11.5px] py-1"
                >
                  <FileDown className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                  <span>Qoralamani yangilash</span>
                </button>
                <button
                  type="button"
                  disabled={postGroupMut.isPending}
                  onClick={() => postGroupMut.mutate(openedGroup.id)}
                  className="excel-btn-primary text-[11.5px] py-1"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>O&apos;tkazish (Provesti)</span>
                </button>
              </>
            )}
            {openedGroup.status === "POSTED" && !openedGroup.is_cancelled && canEditExisting && (
              <button
                type="button"
                disabled={unpostGroupMut.isPending}
                onClick={() => unpostGroupMut.mutate(openedGroup.id)}
                className="excel-btn-secondary text-[11.5px] py-1 text-amber-800 border-amber-300 bg-amber-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Qoralamaga qaytarish</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrintCurrent}
              className="excel-btn-secondary text-[11.5px] py-1"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chop etish</span>
            </button>
            <button
              type="button"
              onClick={() => handleCopyGroupAsNew(openedGroup)}
              className="excel-btn-secondary text-[11.5px] py-1"
            >
              <CopyPlus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Asosida yaratish</span>
            </button>
            {!openedGroup.is_cancelled && (
              <button
                type="button"
                onClick={() => {
                  setCancelErr("");
                  setCancelOpen(true);
                }}
                className="excel-btn-secondary text-[11.5px] py-1 text-[#B91C1C] hover:bg-red-50"
              >
                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bekor qilish</span>
              </button>
            )}
          </div>
        </div>
      )}

      {viewMode === "form" && openedDocId !== null && openedDoc && (
        <div className="surface-card px-3.5 py-2 bg-[#ECFDF5]/60 border-[#107C41]/30 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#0B5C2F]">
              Hujjat № {String(openedDoc.doc_number || openedDocId)}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                openedDoc.is_cancelled
                  ? "bg-red-50 text-[#B91C1C] border border-red-200"
                  : "bg-emerald-50 text-[#107C41] border border-emerald-200"
              }`}
            >
              {openedDoc.is_cancelled ? "Bekor qilingan" : "O'tkazilgan (Faol)"}
            </span>
            <span className="text-slate-600">
              Kiritdi: <strong>{String(openedDoc.created_by_name || "-")}</strong>
            </span>
            {!openedDoc.is_cancelled && (
              <span className="text-slate-600 hidden md:inline">
                ·{" "}
                {canEditExisting
                  ? "1-qatorni tahrirlang yoki '+ Qator' bilan davom eting"
                  : "'+ Qator' bilan yangi qatorlar qo'shib saqlashingiz mumkin"}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {currentDocType && (
              <button
                type="button"
                onClick={handlePrintCurrent}
                className="excel-btn-secondary text-[11.5px] py-1"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chop etish</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCopyAsNew(openedDoc)}
              className="excel-btn-secondary text-[11.5px] py-1"
            >
              <CopyPlus className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Asosida yaratish</span>
            </button>
            {!openedDoc.is_cancelled && (
              <button
                type="button"
                onClick={() => {
                  setCancelErr("");
                  setCancelOpen(true);
                }}
                className="excel-btn-secondary text-[11.5px] py-1 text-[#B91C1C] hover:bg-red-50"
              >
                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bekor qilish</span>
              </button>
            )}
          </div>
        </div>
      )}

      {viewMode === "form" && (!isAnyOpened || Boolean(openedDoc) || Boolean(openedGroup)) && (tab === "income" || tab === "expense" || tab === "transfer") && (
        <DeskWarehouseSheets
          tab={tab}
          saving={saving}
          error={error}
          matList={matList}
          categoryFilter={categoryFilter}
          projectOptions={projectOptions}
          materialOptions={materialOptions}
          supplierOptions={supplierOptions}
          currentStockLookup={currentStockLookup}
          submitAtomicDoc={submitAtomicDoc}
          goToList={() => goToList()}
          incomeDoc={incomeDoc}
          incomeRows={incomeRows}
          incOps={incOps}
          readyIncome={readyIncome}
          incTotalSum={incTotalSum}
          incPaidSum={incPaidSum}
          expenseDoc={expenseDoc}
          expenseRows={expenseRows}
          expOps={expOps}
          readyExpense={readyExpense}
          transferDoc={transferDoc}
          transferRows={transferRows}
          trOps={trOps}
          readyTransfer={readyTransfer}
        />
      )}

      {viewMode === "form" && (!isAnyOpened || Boolean(openedDoc) || Boolean(openedGroup)) && (tab === "payment" || tab === "payroll" || tab === "revenue") && (
        <DeskFinanceSheets
          tab={tab}
          payrollMode={payrollMode}
          setPayrollMode={setPayrollMode}
          saving={saving}
          error={error}
          projectOptions={projectOptions}
          supplierOptions={supplierOptions}
          categoryOptions={categoryOptions}
          brigades={brigades}
          brigadeOptions={brigadeOptions}
          submitAtomicDoc={submitAtomicDoc}
          goToList={() => goToList()}
          paymentDoc={paymentDoc}
          paymentRows={paymentRows}
          payOps={payOps}
          readyPayment={readyPayment}
          payTotalSum={payTotalSum}
          payrollDoc={payrollDoc}
          payrollRows={payrollRows}
          prOps={prOps}
          readyPayroll={readyPayroll}
          prAccruedSum={prAccruedSum}
          prPaidSum={prPaidSum}
          extraDoc={extraDoc}
          extraRows={extraRows}
          extOps={extOps}
          readyExtra={readyExtra}
          extTotalSum={extTotalSum}
          revenueDoc={revenueDoc}
          revenueRows={revenueRows}
          revOps={revOps}
          readyRevenue={readyRevenue}
          revTotalSum={revTotalSum}
        />
      )}

      {viewMode === "form" && (!isAnyOpened || Boolean(openedDoc) || Boolean(openedGroup)) && (tab === "houses" || tab === "rent") && (
        <DeskHousingSheets
          mode={tab}
          housingSub={housingSub}
          setHousingSub={setHousingSub}
          onCreateHouse={() => setSearchParams({ tab: "houses", sub: "house_purchase", mode: "form" })}
          saving={saving}
          error={error}
          projectOptions={projectOptions}
          houseList={houseList}
          houseOptions={houseOptions}
          submitAtomicDoc={submitAtomicDoc}
          goToList={() => goToList()}
          houseRows={houseRows}
          hpOps={hpOps}
          readyHouse={readyHouse}
          housePayRows={housePayRows}
          hppOps={hppOps}
          readyHousePay={readyHousePay}
          allowanceRows={allowanceRows}
          aaOps={aaOps}
          readyAllowance={readyAllowance}
        />
      )}

      <CancelModal
        open={cancelOpen}
        title={openedGroup ? `Hujjat ${openedGroup.doc_number}` : `Hujjat #${openedDocId ?? ""}`}
        loading={cancelOpenedDocMut.isPending}
        error={cancelErr}
        onClose={() => setCancelOpen(false)}
        onConfirm={(reason) => cancelOpenedDocMut.mutate(reason)}
      />

      <DocPrintModal payload={printPayload} onClose={() => setPrintPayload(null)} />
    </div>
  );
}
