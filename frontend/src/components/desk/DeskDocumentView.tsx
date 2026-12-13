import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, CopyPlus, Pencil, Save } from "lucide-react";
import { apiClient, extractErrorMessage } from "../../api/client";
import { CancelModal } from "../CancelModal";
import { NumericInput } from "../NumericInput";
import { useAuthStore } from "../../store/useAuthStore";
import { useUIStore } from "../../store/useUIStore";
import { formatMoney, formatMovementQty, paymentMethodLabel } from "../../utils/format";
import type {
  ApartmentAllowance,
  Brigade,
  ConstructionProject,
  ExpenseType,
  HousePurchase,
  HousePurchasePayment,
  Material,
  MaterialCategory,
  MaterialExpense,
  MaterialIncome,
  MaterialTransfer,
  Paginated,
  PaymentMethod,
  ProjectExpense,
  ProjectRevenue,
  Supplier,
  SupplierPayment,
  WorkerPayroll,
} from "../../types";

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

const DOC_TITLE_MAP: Record<string, string> = {
  income: "Mahsulot kirimi hujjati",
  expense: "Material sarfi hujjati",
  transfer: "Obyektlararo ko'chirish hujjati",
  payment: "Yetkazib beruvchiga to'lov hujjati",
  "payroll:payroll": "Ishchilar haqi hujjati",
  "payroll:extra": "Qo'shimcha xarajat hujjati",
  "housing:house_purchase": "Sotib olingan uy shartnomasi",
  "housing:house_payment": "Uy bo'lib to'lash hujjati",
  "housing:allowance": "Kvartira puli hujjati",
  revenue: "Pul yig'imi / Tushum hujjati",
};

interface DeskDocumentViewProps {
  viewKey: string;
  docId: number;
  onBackToList: () => void;
  onCopyAsNew: (record: Record<string, unknown>) => void;
}

function buildDraftFromDoc(viewKey: string, doc: Record<string, unknown>): Record<string, string> {
  const d: Record<string, string> = {};
  for (const [k, v] of Object.entries(doc)) {
    d[k] = v === null || v === undefined ? "" : String(v);
  }
  if (viewKey === "income") {
    d.paid_amount_uzs = String(doc.paid_amount_uzs ?? doc.total_paid_uzs ?? "0");
  }
  return d;
}

export function DeskDocumentView({
  viewKey,
  docId,
  onBackToList,
  onCopyAsNew,
}: DeskDocumentViewProps) {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const addToast = useUIStore((s) => s.addToast);
  const isSuperAdmin = user?.role === "SUPERADMIN";
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelErr, setCancelErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [editErr, setEditErr] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const closeAfterSaveRef = useRef(false);
  const autoOpenedKeyRef = useRef("");

  const endpoint = DESK_ENDPOINT_MAP[viewKey];

  const { data: doc, isLoading, isError, error } = useQuery<Record<string, unknown>>({
    queryKey: ["desk-doc", viewKey, docId],
    queryFn: async () => (await apiClient.get(`${endpoint}${docId}/`)).data,
    enabled: Boolean(endpoint && docId),
  });

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
    enabled: editing,
  });
  const { data: materials } = useQuery<Material[]>({
    queryKey: ["materials"],
    queryFn: async () => (await apiClient.get("/warehouse/materials/")).data,
    enabled: editing && (viewKey === "income" || viewKey === "expense" || viewKey === "transfer"),
  });
  const { data: suppliersData } = useQuery<Paginated<Supplier>>({
    queryKey: ["suppliers"],
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/", { params: { page_size: 500 } })).data,
    enabled: editing && (viewKey === "income" || viewKey === "payment"),
  });
  const { data: categories } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
    enabled: editing && viewKey === "payment",
  });
  const { data: expenseTypes } = useQuery<ExpenseType[]>({
    queryKey: ["expense-types"],
    queryFn: async () => (await apiClient.get("/finance/expense-types/")).data,
    enabled: editing && viewKey === "payroll:extra",
  });
  const { data: brigades = [] } = useQuery<Brigade[]>({
    queryKey: ["brigades"],
    queryFn: async () => (await apiClient.get("/finance/brigades/")).data,
    enabled: editing && viewKey === "payroll:payroll",
  });

  const saveMut = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => apiClient.patch(`${endpoint}${docId}/`, payload),
    onSuccess: () => {
      addToast("success", "Hujjat muvaffaqiyatli saqlandi!");
      setEditErr("");
      queryClient.invalidateQueries();
      if (closeAfterSaveRef.current) {
        closeAfterSaveRef.current = false;
        onBackToList();
      }
    },
    onError: (err) => {
      closeAfterSaveRef.current = false;
      setEditErr(extractErrorMessage(err));
    },
  });

  // Auto-open editable 1C document form immediately on double-click for active records
  useEffect(() => {
    if (!doc) return;
    const key = `${viewKey}:${docId}:${String(doc.is_cancelled ?? false)}`;
    if (autoOpenedKeyRef.current === key) return;
    autoOpenedKeyRef.current = key;
    if (isSuperAdmin && !doc.is_cancelled) {
      setDraft(buildDraftFromDoc(viewKey, doc));
      setEditErr("");
      setEditing(true);
    } else {
      setEditing(false);
    }
  }, [doc, viewKey, docId, isSuperAdmin]);

  // Esc closes back to Forma spiska when no inner dialog/dropdown is open
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || cancelOpen) return;
      if (document.querySelector('[role="dialog"], [aria-expanded="true"]')) return;
      onBackToList();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [cancelOpen, onBackToList]);

  const cancelMut = useMutation({
    mutationFn: async (reason: string) =>
      apiClient.post(`${endpoint}${docId}/cancel/`, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Hujjat bekor qilindi va hisob-kitob yangilandi.");
      setCancelOpen(false);
      setCancelErr("");
      queryClient.invalidateQueries();
    },
    onError: (err) => setCancelErr(extractErrorMessage(err)),
  });

  if (isLoading) {
    return (
      <div className="surface-card p-6 text-center text-[13px] text-slate-600">
        Hujjat yuklanmoqda...
      </div>
    );
  }

  if (isError || !doc) {
    return (
      <div className="surface-card p-5 space-y-3">
        <div className="text-[13px] text-[#B91C1C]">
          Hujjatni ochib bo&apos;lmadi: {isError ? extractErrorMessage(error) : "Topilmadi"}
        </div>
        <button type="button" onClick={onBackToList} className="excel-btn-secondary text-[12.5px]">
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Ro&apos;yxatga qaytish</span>
        </button>
      </div>
    );
  }

  const isCancelled = Boolean(doc.is_cancelled);
  const cancelReason = String(doc.cancel_reason ?? "");
  const dateStr = String(doc.date ?? "");
  const notesStr = String(doc.notes ?? "");
  const createdBy = String(doc.created_by_name ?? "");
  const projectLabel =
    viewKey === "transfer"
      ? `${String(doc.from_project_name ?? "")} → ${String(doc.to_project_name ?? "")}`
      : String(doc.project_name ?? "");

  const startEdit = () => {
    setDraft(buildDraftFromDoc(viewKey, doc));
    setEditErr("");
    setEditing(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    setEditErr("");
    const payload: Record<string, unknown> = { date: draft.date, notes: draft.notes ?? "" };
    const isUsd = draft.currency === "USD";
    if (viewKey === "income") {
      Object.assign(payload, {
        project: Number(draft.project),
        material: Number(draft.material),
        supplier: Number(draft.supplier),
        quantity: draft.quantity,
        unit_price: draft.unit_price,
        currency: draft.currency || "UZS",
        exchange_rate: isUsd ? draft.exchange_rate : "1.00",
        paid_amount_uzs: draft.paid_amount_uzs || "0.00",
        payment_method: draft.payment_method || "CASH",
        invoice_number: draft.invoice_number ?? "",
        size_spec: draft.size_spec ?? "",
        input_unit: "",
        input_quantity: null,
        input_unit_price: null,
      });
    } else if (viewKey === "expense") {
      Object.assign(payload, {
        project: Number(draft.project),
        material: Number(draft.material),
        quantity: draft.quantity,
        block_or_floor: draft.block_or_floor ?? "",
        input_unit: "",
        input_quantity: null,
      });
    } else if (viewKey === "transfer") {
      Object.assign(payload, {
        from_project: Number(draft.from_project),
        to_project: Number(draft.to_project),
        material: Number(draft.material),
        quantity: draft.quantity,
        input_unit: "",
        input_quantity: null,
      });
    } else if (viewKey === "payment") {
      Object.assign(payload, {
        project: Number(draft.project),
        supplier: Number(draft.supplier),
        category: Number(draft.category),
        amount: draft.amount,
        currency: draft.currency || "UZS",
        exchange_rate: isUsd ? draft.exchange_rate : "1.00",
        payment_method: draft.payment_method || "CASH",
      });
    } else if (viewKey === "payroll:payroll") {
      Object.assign(payload, {
        project: Number(draft.project),
        brigade: draft.brigade ? Number(draft.brigade) : null,
        worker_or_brigade_name: draft.worker_or_brigade_name,
        work_description: draft.work_description ?? "",
        accrued_amount_uzs: draft.accrued_amount_uzs || "0.00",
        paid_amount_uzs: draft.paid_amount_uzs || "0.00",
        payment_method: draft.payment_method || "CASH",
      });
    } else if (viewKey === "payroll:extra") {
      Object.assign(payload, {
        project: Number(draft.project),
        category: draft.category,
        title: draft.title,
        amount: draft.amount,
        currency: draft.currency || "UZS",
        exchange_rate: isUsd ? draft.exchange_rate : "1.00",
        payment_method: draft.payment_method || "CASH",
      });
    } else if (viewKey === "housing:house_purchase") {
      Object.assign(payload, {
        project: Number(draft.project),
        owner_name: draft.owner_name,
        owner_phone: draft.owner_phone ?? "",
        house_address: draft.house_address,
        cadastral_number: draft.cadastral_number ?? "",
        agreed_price: draft.agreed_price,
        currency: draft.currency || "UZS",
        exchange_rate: isUsd ? draft.exchange_rate : "1.00",
      });
    } else if (viewKey === "housing:house_payment") {
      Object.assign(payload, {
        amount: draft.amount,
        currency: draft.currency || "UZS",
        exchange_rate: isUsd ? draft.exchange_rate : "1.00",
        payment_method: draft.payment_method || "CASH",
      });
    } else if (viewKey === "housing:allowance") {
      Object.assign(payload, {
        project: Number(draft.project),
        recipient_name: draft.recipient_name,
        recipient_phone: draft.recipient_phone ?? "",
        period_month: draft.period_month ?? "",
        amount: draft.amount,
        currency: draft.currency || "UZS",
        exchange_rate: isUsd ? draft.exchange_rate : "1.00",
        payment_method: draft.payment_method || "CASH",
      });
    } else if (viewKey === "revenue") {
      Object.assign(payload, {
        project: Number(draft.project),
        source_type: draft.source_type,
        payer_name: draft.payer_name,
        apartment_info: draft.apartment_info ?? "",
        amount: draft.amount,
        currency: draft.currency || "UZS",
        exchange_rate: isUsd ? draft.exchange_rate : "1.00",
        payment_method: draft.payment_method || "CASH",
      });
    }
    saveMut.mutate(payload);
  };

  const projects = projectsData?.results ?? [];
  const matList = materials ?? [];
  const supList = suppliersData?.results ?? [];
  const catList = categories ?? [];
  const expTypeList = expenseTypes ?? [];

  return (
    <div className="surface-card">
      {/* 1C Element Toolbar */}
      <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onBackToList}
            className="excel-btn-secondary text-[12px] py-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ro&apos;yxatga (Forma spiska)</span>
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-bold text-[14px] text-slate-900">
                {DOC_TITLE_MAP[viewKey]} № {docId}
              </h2>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  isCancelled
                    ? "bg-red-50 text-[#B91C1C] border border-red-200"
                    : "bg-emerald-50 text-[#107C41] border border-emerald-200"
                }`}
              >
                {isCancelled ? "Bekor qilingan" : "O'tkazilgan (Faol)"}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-600">
              Sana: <strong>{dateStr}</strong> · Kiritdi: <strong>{createdBy || "-"}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCopyAsNew(doc)}
            className="excel-btn-primary text-[12px] py-1"
          >
            <CopyPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Asosida yaratish (Nusxalash)</span>
          </button>
          {isSuperAdmin && !isCancelled && !editing && (
            <button
              type="button"
              onClick={startEdit}
              className="excel-btn-secondary text-[12px] py-1 text-[#107C41]"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tahrirlash</span>
            </button>
          )}
          {!isCancelled && (
            <button
              type="button"
              onClick={() => {
                setCancelErr("");
                setCancelOpen(true);
              }}
              className="excel-btn-secondary text-[12px] py-1 text-[#B91C1C] hover:bg-red-50"
            >
              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Bekor qilish</span>
            </button>
          )}
        </div>
      </div>

      {/* 1C Header Rekvizits */}
      <div className="px-3.5 py-2.5 bg-[#F1F5F9] border-b border-[#CBD5E1] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[12.5px]">
        <div>
          <span className="block text-[11px] text-slate-500">Loyiha / Yo&apos;nalish</span>
          <span className="font-semibold text-slate-900">{projectLabel || "-"}</span>
        </div>
        <div>
          <span className="block text-[11px] text-slate-500">Sana</span>
          <span className="font-semibold tabular-nums text-slate-900">{dateStr}</span>
        </div>
        {"payment_method" in doc && Boolean(doc.payment_method) && (
          <div>
            <span className="block text-[11px] text-slate-500">To&apos;lov usuli / Valyuta</span>
            <span className="font-semibold text-slate-900">
              {paymentMethodLabel(doc.payment_method as PaymentMethod)}
              {"currency" in doc && doc.currency ? ` · ${String(doc.currency)}` : ""}
              {doc.currency === "USD" && doc.exchange_rate
                ? ` (${formatMoney(String(doc.exchange_rate))})`
                : ""}
            </span>
          </div>
        )}
        <div>
          <span className="block text-[11px] text-slate-500">Izoh</span>
          <span className="text-slate-800">{notesStr || "—"}</span>
        </div>
      </div>

      {isCancelled && (
        <div className="mx-3.5 mt-3 rounded-[5px] border border-red-300 bg-red-50 px-3 py-2 text-[12px] text-[#B91C1C]">
          <strong>Bekor qilingan sababi:</strong> {cancelReason || "Ko'rsatilmagan"}
        </div>
      )}

      {editing && !isCancelled && (
        <form
          onSubmit={handleSaveEdit}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !saveMut.isPending) {
              e.preventDefault();
              closeAfterSaveRef.current = true;
              e.currentTarget.requestSubmit();
            }
          }}
          className="m-3.5 p-3.5 rounded-[5px] border border-[#107C41]/40 bg-emerald-50/40 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#CBD5E1]">
            <h3 className="text-[13px] font-bold text-[#0B5C2F]">
              Hujjat #{docId} — Tahrirlash va saqlash (Ctrl+Enter)
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="submit"
                disabled={saveMut.isPending}
                onClick={() => {
                  closeAfterSaveRef.current = true;
                }}
                className="excel-btn-primary text-[12px] py-1"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{saveMut.isPending ? "Saqlanmoqda..." : "Saqlash va yopish"}</span>
              </button>
              <button
                type="submit"
                disabled={saveMut.isPending}
                onClick={() => {
                  closeAfterSaveRef.current = false;
                }}
                className="excel-btn-secondary text-[12px] py-1 text-[#107C41]"
              >
                <span>Saqlash</span>
              </button>
              <button type="button" onClick={() => setEditing(false)} className="excel-btn-secondary text-[12px] py-1">
                Ko&apos;rish rejimi
              </button>
            </div>
          </div>

          {editErr && (
            <div className="rounded border border-[#B91C1C] bg-red-50 px-2.5 py-1.5 text-[12px] text-[#B91C1C]">
              {editErr}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[12px]">
            {viewKey === "transfer" ? (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Manba loyiha *</label>
                  <select
                    aria-label="Manba loyiha"
                    value={draft.from_project}
                    onChange={(e) => setDraft({ ...draft, from_project: e.target.value })}
                    className="excel-input w-full bg-white"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Qabul qiluvchi loyiha *</label>
                  <select
                    aria-label="Qabul qiluvchi loyiha"
                    value={draft.to_project}
                    onChange={(e) => setDraft({ ...draft, to_project: e.target.value })}
                    className="excel-input w-full bg-white"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </>
            ) : viewKey !== "housing:house_payment" ? (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Loyiha *</label>
                <select
                  aria-label="Loyiha"
                  value={draft.project}
                  onChange={(e) => setDraft({ ...draft, project: e.target.value })}
                  className="excel-input w-full bg-white"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            ) : null}

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Sana *</label>
              <input
                aria-label="Sana"
                type="date"
                required
                value={draft.date || ""}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                className="excel-input w-full"
              />
            </div>

            {"payment_method" in doc && viewKey !== "housing:house_purchase" && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">To&apos;lov usuli</label>
                <select
                  aria-label="To'lov usuli"
                  value={draft.payment_method || "CASH"}
                  onChange={(e) => setDraft({ ...draft, payment_method: e.target.value })}
                  className="excel-input w-full bg-white"
                >
                  <option value="CASH">Naqd</option>
                  <option value="BANK_TRANSFER">Shotdan</option>
                </select>
              </div>
            )}

            {"currency" in doc && viewKey !== "payroll:payroll" && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Valyuta / Kurs</label>
                <div className="flex gap-1">
                  <select
                    aria-label="Valyuta"
                    value={draft.currency || "UZS"}
                    onChange={(e) => setDraft({ ...draft, currency: e.target.value })}
                    className="excel-input w-[72px] bg-white shrink-0"
                  >
                    <option value="UZS">UZS</option>
                    <option value="USD">USD</option>
                  </select>
                  {draft.currency === "USD" && (
                    <NumericInput
                      aria-label="Valyuta kursi"
                      mode="rate"
                      min={1}
                      value={draft.exchange_rate || "12850"}
                      onValueChange={(v) => setDraft({ ...draft, exchange_rate: v })}
                      className="excel-input w-full text-right min-w-0"
                    />
                  )}
                </div>
              </div>
            )}

            {(viewKey === "income" || viewKey === "expense" || viewKey === "transfer") && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Material *</label>
                <select
                  aria-label="Material"
                  value={draft.material}
                  onChange={(e) => setDraft({ ...draft, material: e.target.value })}
                  className="excel-input w-full bg-white"
                >
                  {matList.map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>
                  ))}
                </select>
              </div>
            )}

            {(viewKey === "income" || viewKey === "payment") && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Yetkazib beruvchi *</label>
                <select
                  aria-label="Yetkazib beruvchi"
                  value={draft.supplier}
                  onChange={(e) => setDraft({ ...draft, supplier: e.target.value })}
                  className="excel-input w-full bg-white"
                >
                  {supList.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
            )}

            {(viewKey === "income" || viewKey === "expense" || viewKey === "transfer") && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Miqdor ({String(doc.material_unit ?? "bazaviy birlik")}) *
                </label>
                <NumericInput
                  aria-label="Miqdor"
                  mode="quantity"
                  min={0.01}
                  value={draft.quantity || ""}
                  onValueChange={(v) => setDraft({ ...draft, quantity: v })}
                  className="excel-input w-full text-right"
                />
              </div>
            )}

            {viewKey === "income" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Birlik narxi *</label>
                  <NumericInput
                    aria-label="Birlik narxi"
                    mode="currency"
                    min={0}
                    value={draft.unit_price || ""}
                    onValueChange={(v) => setDraft({ ...draft, unit_price: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">To&apos;langan (UZS)</label>
                  <NumericInput
                    aria-label="To'langan (UZS)"
                    mode="currency"
                    min={0}
                    value={draft.paid_amount_uzs || ""}
                    onValueChange={(v) => setDraft({ ...draft, paid_amount_uzs: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Nakladnoy №</label>
                  <input
                    aria-label="Nakladnoy raqami"
                    value={draft.invoice_number || ""}
                    onChange={(e) => setDraft({ ...draft, invoice_number: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
              </>
            )}

            {viewKey === "expense" && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Blok / Qavat</label>
                <input
                  aria-label="Blok / Qavat"
                  value={draft.block_or_floor || ""}
                  onChange={(e) => setDraft({ ...draft, block_or_floor: e.target.value })}
                  className="excel-input w-full"
                />
              </div>
            )}

            {viewKey === "payment" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Kategoriya *</label>
                  <select
                    aria-label="Kategoriya"
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="excel-input w-full bg-white"
                  >
                    {catList.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Summa *</label>
                  <NumericInput
                    aria-label="Summa"
                    mode="currency"
                    min={0.01}
                    value={draft.amount || ""}
                    onValueChange={(v) => setDraft({ ...draft, amount: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
              </>
            )}

            {viewKey === "payroll:payroll" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Brigada / Ishchi *</label>
                  <select
                    aria-label="Brigada tanlash"
                    value={draft.brigade || ""}
                    onChange={(e) => {
                      const br = brigades.find((b) => String(b.id) === e.target.value);
                      setDraft({
                        ...draft,
                        brigade: e.target.value,
                        worker_or_brigade_name: br ? br.name : draft.worker_or_brigade_name,
                      });
                    }}
                    className="excel-input w-full mb-1 bg-white"
                  >
                    <option value="">Ro&apos;yxatdan brigada tanlang...</option>
                    {brigades.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Ishchi / Brigada"
                    required
                    value={draft.worker_or_brigade_name || ""}
                    onChange={(e) => setDraft({ ...draft, worker_or_brigade_name: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Bajarilgan ish</label>
                  <input
                    aria-label="Bajarilgan ish"
                    value={draft.work_description || ""}
                    onChange={(e) => setDraft({ ...draft, work_description: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Hisoblangan (UZS)</label>
                  <NumericInput
                    aria-label="Hisoblangan (UZS)"
                    mode="currency"
                    min={0}
                    value={draft.accrued_amount_uzs || ""}
                    onValueChange={(v) => setDraft({ ...draft, accrued_amount_uzs: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Berilgan (UZS)</label>
                  <NumericInput
                    aria-label="Berilgan (UZS)"
                    mode="currency"
                    min={0}
                    value={draft.paid_amount_uzs || ""}
                    onValueChange={(v) => setDraft({ ...draft, paid_amount_uzs: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
              </>
            )}

            {viewKey === "payroll:extra" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Xarajat turi *</label>
                  <select
                    aria-label="Xarajat turi"
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="excel-input w-full bg-white"
                  >
                    {expTypeList.map((et) => (
                      <option key={et.code} value={et.code}>{et.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Xarajat nomi *</label>
                  <input
                    aria-label="Xarajat nomi"
                    required
                    value={draft.title || ""}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Summa *</label>
                  <NumericInput
                    aria-label="Summa"
                    mode="currency"
                    min={0.01}
                    value={draft.amount || ""}
                    onValueChange={(v) => setDraft({ ...draft, amount: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
              </>
            )}

            {viewKey === "housing:house_purchase" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Uy egasi *</label>
                  <input
                    aria-label="Uy egasi"
                    required
                    value={draft.owner_name || ""}
                    onChange={(e) => setDraft({ ...draft, owner_name: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Telefon</label>
                  <NumericInput
                    aria-label="Telefon"
                    mode="phone"
                    value={draft.owner_phone || ""}
                    onValueChange={(v) => setDraft({ ...draft, owner_phone: v })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Manzil *</label>
                  <input
                    aria-label="Manzil"
                    required
                    value={draft.house_address || ""}
                    onChange={(e) => setDraft({ ...draft, house_address: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Kelishilgan narx *</label>
                  <NumericInput
                    aria-label="Kelishilgan narx"
                    mode="currency"
                    min={0.01}
                    value={draft.agreed_price || ""}
                    onValueChange={(v) => setDraft({ ...draft, agreed_price: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
              </>
            )}

            {viewKey === "housing:house_payment" && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">To&apos;lov summasi *</label>
                <NumericInput
                  mode="currency"
                  min={0.01}
                  value={draft.amount || ""}
                  onValueChange={(v) => setDraft({ ...draft, amount: v })}
                  className="excel-input w-full text-right"
                />
              </div>
            )}

            {viewKey === "housing:allowance" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Oluvchi *</label>
                  <input
                    aria-label="Oluvchi"
                    required
                    value={draft.recipient_name || ""}
                    onChange={(e) => setDraft({ ...draft, recipient_name: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Telefon</label>
                  <NumericInput
                    aria-label="Telefon"
                    mode="phone"
                    value={draft.recipient_phone || ""}
                    onValueChange={(v) => setDraft({ ...draft, recipient_phone: v })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Qaysi oy</label>
                  <input
                    aria-label="Qaysi oy"
                    type="month"
                    value={draft.period_month || ""}
                    onChange={(e) => setDraft({ ...draft, period_month: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Summa *</label>
                  <NumericInput
                    aria-label="Summa"
                    mode="currency"
                    min={0.01}
                    value={draft.amount || ""}
                    onValueChange={(v) => setDraft({ ...draft, amount: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
              </>
            )}

            {viewKey === "revenue" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Manba *</label>
                  <select
                    aria-label="Manba"
                    value={draft.source_type || "APARTMENT_SALE"}
                    onChange={(e) => setDraft({ ...draft, source_type: e.target.value })}
                    className="excel-input w-full bg-white"
                  >
                    <option value="APARTMENT_SALE">Kvartira sotish</option>
                    <option value="INVESTOR">Investor ulushi</option>
                    <option value="LOAN">Qarz / Kredit</option>
                    <option value="OPENING_BALANCE">Boshlang&apos;ich qoldiq</option>
                    <option value="OTHER">Boshqa tushum</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">To&apos;lovchi *</label>
                  <input
                    aria-label="To'lovchi"
                    required
                    value={draft.payer_name || ""}
                    onChange={(e) => setDraft({ ...draft, payer_name: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Kvartira / Shartnoma</label>
                  <input
                    aria-label="Kvartira / Shartnoma"
                    value={draft.apartment_info || ""}
                    onChange={(e) => setDraft({ ...draft, apartment_info: e.target.value })}
                    className="excel-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Summa *</label>
                  <NumericInput
                    aria-label="Summa"
                    mode="currency"
                    min={0.01}
                    value={draft.amount || ""}
                    onValueChange={(v) => setDraft({ ...draft, amount: v })}
                    className="excel-input w-full text-right"
                  />
                </div>
              </>
            )}

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Izoh</label>
              <input
                aria-label="Izoh"
                value={draft.notes || ""}
                onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>
        </form>
      )}

      {/* 1C Tabular Section */}
      <div className="p-3.5 overflow-x-auto">
        {viewKey === "income" && (() => {
          const r = doc as unknown as MaterialIncome;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Yetkazib beruvchi</th>
                  <th>Nakladnoy</th>
                  <th className="text-right">Miqdor</th>
                  <th className="text-right">Narx</th>
                  <th className="text-right">Jami (UZS)</th>
                  <th className="text-right">To&apos;langan (UZS)</th>
                  <th className="text-right">Qarz (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.material_name}</td>
                  <td>{r.supplier_name}</td>
                  <td>{r.invoice_number || "—"}</td>
                  <td className="num-cell">
                    {formatMovementQty(r)}
                    {r.size_spec ? ` · ${r.size_spec}` : ""}
                  </td>
                  <td className="num-cell">
                    {r.input_unit && r.input_unit !== r.material_unit && r.input_unit_price
                      ? `${formatMoney(r.input_unit_price)} ${r.currency}/${r.input_unit}`
                      : `${formatMoney(r.unit_price)} ${r.currency}`}
                  </td>
                  <td className="num-cell font-bold">{formatMoney(r.total_price_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">{formatMoney(r.total_paid_uzs)}</td>
                  <td className="num-cell text-[#B91C1C] font-semibold">{formatMoney(r.debt_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "expense" && (() => {
          const r = doc as unknown as MaterialExpense;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th className="text-right">Miqdor</th>
                  <th>Blok / Qavat</th>
                  <th className="text-right">Birlik tannarxi</th>
                  <th className="text-right">Jami tannarx (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.material_name}</td>
                  <td className="num-cell">{formatMovementQty(r)}</td>
                  <td>{r.block_or_floor || "—"}</td>
                  <td className="num-cell">{formatMoney(r.unit_cost_snapshot)}</td>
                  <td className="num-cell font-bold text-[#B91C1C]">{formatMoney(r.total_cost_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "transfer" && (() => {
          const r = doc as unknown as MaterialTransfer;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Qaysi obyektdan</th>
                  <th>Qaysi obyektga</th>
                  <th className="text-right">Miqdor</th>
                  <th className="text-right">Birlik tannarxi</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.material_name}</td>
                  <td>{r.from_project_name}</td>
                  <td className="font-semibold text-[#107C41]">{r.to_project_name}</td>
                  <td className="num-cell">{formatMovementQty(r)}</td>
                  <td className="num-cell">{formatMoney(r.unit_cost_snapshot)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "payment" && (() => {
          const r = doc as unknown as SupplierPayment;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Yetkazib beruvchi</th>
                  <th>Kategoriya</th>
                  <th className="text-right">Summa ({r.currency})</th>
                  <th className="text-right">Jami (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.supplier_name}</td>
                  <td>{r.category_name}</td>
                  <td className="num-cell">{formatMoney(r.amount)}</td>
                  <td className="num-cell font-bold text-[#15803D]">{formatMoney(r.amount_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "payroll:payroll" && (() => {
          const r = doc as unknown as WorkerPayroll;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Ishchi / Brigada</th>
                  <th>Bajarilgan ish</th>
                  <th className="text-right">Hisoblangan (UZS)</th>
                  <th className="text-right">Berilgan (UZS)</th>
                  <th className="text-right">Qarz (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.worker_or_brigade_name}</td>
                  <td>{r.work_description || "—"}</td>
                  <td className="num-cell">{formatMoney(r.accrued_amount_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">{formatMoney(r.paid_amount_uzs)}</td>
                  <td className="num-cell text-[#B91C1C] font-semibold">{formatMoney(r.debt_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "payroll:extra" && (() => {
          const r = doc as unknown as ProjectExpense;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Xarajat turi</th>
                  <th>Nomi</th>
                  <th className="text-right">Summa ({r.currency})</th>
                  <th className="text-right">Jami (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{r.category_display}</td>
                  <td className="font-semibold">{r.title}</td>
                  <td className="num-cell">{formatMoney(r.amount)}</td>
                  <td className="num-cell font-bold text-[#B91C1C]">{formatMoney(r.amount_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "housing:house_purchase" && (() => {
          const r = doc as unknown as HousePurchase;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Uy egasi</th>
                  <th>Telefon</th>
                  <th>Manzil</th>
                  <th>Kadastr №</th>
                  <th className="text-right">Kelishilgan (UZS)</th>
                  <th className="text-right">To&apos;langan (UZS)</th>
                  <th className="text-right">Qarz (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.owner_name}</td>
                  <td className="tabular-nums">{r.owner_phone || "—"}</td>
                  <td>{r.house_address}</td>
                  <td>{r.cadastral_number || "—"}</td>
                  <td className="num-cell">{formatMoney(r.agreed_price_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">{formatMoney(r.paid_uzs)}</td>
                  <td className="num-cell text-[#B91C1C] font-semibold">{formatMoney(r.debt_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "housing:house_payment" && (() => {
          const r = doc as unknown as HousePurchasePayment;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Uy egasi</th>
                  <th>Manzil</th>
                  <th className="text-right">Summa ({r.currency})</th>
                  <th className="text-right">Jami (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.owner_name}</td>
                  <td>{r.house_address}</td>
                  <td className="num-cell">{formatMoney(r.amount)}</td>
                  <td className="num-cell font-bold text-[#15803D]">{formatMoney(r.amount_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "housing:allowance" && (() => {
          const r = doc as unknown as ApartmentAllowance;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Oluvchi</th>
                  <th>Telefon</th>
                  <th>Qaysi oy</th>
                  <th>Bog&apos;langan uy</th>
                  <th className="text-right">Summa ({r.currency})</th>
                  <th className="text-right">Jami (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">{r.recipient_name}</td>
                  <td className="tabular-nums">{r.recipient_phone || "—"}</td>
                  <td>{r.period_month || "—"}</td>
                  <td>{r.house_label || "Alohida kishi"}</td>
                  <td className="num-cell">{formatMoney(r.amount)}</td>
                  <td className="num-cell font-bold text-[#B91C1C]">{formatMoney(r.amount_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}

        {viewKey === "revenue" && (() => {
          const r = doc as unknown as ProjectRevenue;
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Manba</th>
                  <th>To&apos;lovchi</th>
                  <th>Kvartira / Shartnoma</th>
                  <th className="text-right">Summa ({r.currency})</th>
                  <th className="text-right">Jami (UZS)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{r.source_type_display}</td>
                  <td className="font-semibold">{r.payer_name}</td>
                  <td>{r.apartment_info || "—"}</td>
                  <td className="num-cell">{formatMoney(r.amount)}</td>
                  <td className="num-cell font-bold text-[#15803D]">{formatMoney(r.amount_uzs)}</td>
                </tr>
              </tbody>
            </table>
          );
        })()}
      </div>

      <CancelModal
        open={cancelOpen}
        title={`${DOC_TITLE_MAP[viewKey]} #${docId}`}
        loading={cancelMut.isPending}
        error={cancelErr}
        onClose={() => setCancelOpen(false)}
        onConfirm={(reason) => cancelMut.mutate(reason)}
      />
    </div>
  );
}
