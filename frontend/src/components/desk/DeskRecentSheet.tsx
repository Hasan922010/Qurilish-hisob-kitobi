import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, FolderOpen, Plus, Search } from "lucide-react";
import { apiClient, extractErrorMessage } from "../../api/client";
import { CancelModal } from "../CancelModal";
import { PaginationBar } from "../PaginationBar";
import { SortableTh } from "../SortableTh";
import { DESK_ENDPOINT_MAP } from "./DeskCommon";
import { useUIStore } from "../../store/useUIStore";
import { formatMoney, formatMovementQty, paymentMethodLabel } from "../../utils/format";
import type {
  ApartmentAllowance,
  DocumentGroup,
  HousePurchase,
  HousePurchasePayment,
  MaterialExpense,
  MaterialIncome,
  MaterialTransfer,
  Paginated,
  ProjectExpense,
  ProjectRevenue,
  SupplierPayment,
  WorkerPayroll,
} from "../../types";

export type DeskTabKey =
  | "income"
  | "expense"
  | "transfer"
  | "payment"
  | "payroll"
  | "housing"
  | "revenue";

interface DeskRecentSheetProps {
  tab: DeskTabKey;
  payrollMode: "payroll" | "extra";
  housingSub: "house_purchase" | "house_payment" | "allowance";
  subHeader?: React.ReactNode;
  onOpenDoc?: (id: number, docGroupId?: number | null) => void;
  onOpenGroupDoc?: (groupId: number) => void;
  onCreateNew?: () => void;
}

const VIEW_TO_DOC_TYPE: Record<string, DocumentGroup["doc_type"]> = {
  income: "INCOME",
  expense: "EXPENSE",
  transfer: "TRANSFER",
  payment: "PAYMENT",
  "payroll:payroll": "PAYROLL",
  "payroll:extra": "EXTRA",
  revenue: "REVENUE",
};

export function DeskRecentSheet({
  tab,
  payrollMode,
  housingSub,
  subHeader,
  onOpenDoc,
  onOpenGroupDoc,
  onCreateNew,
}: DeskRecentSheetProps) {
  const queryClient = useQueryClient();
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);

  const [filters, setFilters] = useState({
    viewKey: "",
    projectId: selectedProjectId,
    page: 1,
    search: "",
    ordering: "",
  });
  const [showCancelled, setShowCancelled] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number>(-1);
  const [cancelTarget, setCancelTarget] = useState<{ endpoint: string; title: string } | null>(null);
  const [cancelErr, setCancelErr] = useState("");

  const viewKey =
    tab === "payroll"
      ? `payroll:${payrollMode}`
      : tab === "housing"
      ? `housing:${housingSub}`
      : tab;

  // Derive view-scoped pagination/filter state synchronously so tab switches never query stale page numbers
  const sameView = filters.viewKey === viewKey;
  const page = sameView && filters.projectId === selectedProjectId ? filters.page : 1;
  const search = sameView ? filters.search : "";
  const ordering = sameView ? filters.ordering : "";

  const setPage = (nextPage: number) =>
    setFilters({ viewKey, projectId: selectedProjectId, page: nextPage, search, ordering });
  const setSearch = (nextSearch: string) =>
    setFilters({ viewKey, projectId: selectedProjectId, page: 1, search: nextSearch, ordering });
  const handleSort = (nextOrdering: string) =>
    setFilters({ viewKey, projectId: selectedProjectId, page: 1, search, ordering: nextOrdering });

  const endpointMap = DESK_ENDPOINT_MAP;

  const titleMap: Record<string, string> = {
    income: "Kirimlar ro'yxati — Forma spiska",
    expense: "Material sarflari — Forma spiska",
    transfer: "Ko'chirishlar — Forma spiska",
    payment: "Yetkazib beruvchi to'lovlari — Forma spiska",
    "payroll:payroll": "Ishchilar haqi — Forma spiska",
    "payroll:extra": "Qo'shimcha xarajatlar — Forma spiska",
    "housing:house_purchase": "Sotib olingan uylar — Forma spiska",
    "housing:house_payment": "Uy bo'yicha to'lovlar — Forma spiska",
    "housing:allowance": "Kvartira puli to'lovlari — Forma spiska",
    revenue: "Pul yig'imi / tushumlar — Forma spiska",
  };

  const endpoint = endpointMap[viewKey];

  useEffect(() => {
    if (!onCreateNew) return;
    const onInsert = (e: KeyboardEvent) => {
      if (e.key !== "Insert" || document.querySelector('[role="dialog"]')) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) {
        return;
      }
      e.preventDefault();
      onCreateNew();
    };
    window.addEventListener("keydown", onInsert);
    return () => window.removeEventListener("keydown", onInsert);
  }, [onCreateNew]);

  const { data, isLoading } = useQuery<Paginated<unknown>>({
    queryKey: ["desk-recent", viewKey, selectedProjectId, showCancelled, page, search, ordering],
    queryFn: async () => {
      const params: Record<string, string | number | boolean> = { page, page_size: 25 };
      if (selectedProjectId && viewKey !== "transfer") params.project = selectedProjectId;
      if (!showCancelled) params.is_cancelled = false;
      if (search.trim()) params.search = search.trim();
      if (ordering) params.ordering = ordering;
      return (await apiClient.get(endpoint, { params })).data;
    },
  });

  const docType = VIEW_TO_DOC_TYPE[viewKey];
  const { data: draftsData } = useQuery<Paginated<DocumentGroup>>({
    queryKey: ["desk-draft-groups", docType, selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get("/warehouse/documents/", {
          params: {
            doc_type: docType,
            status: "DRAFT",
            is_cancelled: "false",
            project: selectedProjectId || undefined,
            page_size: 20,
          },
        })
      ).data,
    enabled: Boolean(docType),
  });

  const rows = (data?.results ?? []) as { id: number; doc_group?: number | null }[];
  const safeSelectedIdx = selectedIdx >= 0 && selectedIdx < rows.length ? selectedIdx : -1;

  useEffect(() => {
    setSelectedIdx(-1);
  }, [viewKey, page, search, showCancelled, selectedProjectId]);

  useEffect(() => {
    if (!onOpenDoc) return;
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) {
        return;
      }
      if (rows.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(rows.length - 1, i < 0 ? 0 : i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i < 0 ? 0 : i - 1));
      } else if (e.key === "Enter" && safeSelectedIdx >= 0) {
        e.preventDefault();
        const item = rows[safeSelectedIdx];
        if (item) onOpenDoc(item.id, item.doc_group);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenDoc, rows, safeSelectedIdx]);

  const cancelMut = useMutation({
    mutationFn: async ({ ep, reason }: { ep: string; reason: string }) =>
      apiClient.post(ep, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Yozuv bekor qilindi va hisob-kitob yangilandi.");
      setCancelTarget(null);
      setCancelErr("");
      queryClient.invalidateQueries();
    },
    onError: (err) => setCancelErr(extractErrorMessage(err)),
  });

  const drafts = draftsData?.results ?? [];

  const renderCancelBtn = (
    id: number,
    isCancelled: boolean,
    cancelReason: string,
    cancelUrl: string,
    label: string,
    docGroupId?: number | null,
    docNumber?: string
  ) => (
    <div className="inline-flex items-center gap-1 whitespace-nowrap">
      {docNumber && (
        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10.5px]">
          {docNumber}
        </span>
      )}
      {onOpenDoc && (
        <button
          type="button"
          onClick={() => onOpenDoc(id, docGroupId)}
          title="Hujjatni ochish (Forma elementa)"
          className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11px] font-semibold text-[#107C41] bg-emerald-50 hover:bg-emerald-100 rounded"
        >
          <FolderOpen className="w-3 h-3" aria-hidden="true" />
          <span>Ochish</span>
        </button>
      )}
      {isCancelled ? (
        <span className="text-[11px] text-[#B91C1C]" title={cancelReason}>
          Bekor
        </span>
      ) : (
        <button
          type="button"
          onClick={() => {
            setCancelErr("");
            setCancelTarget({ endpoint: cancelUrl, title: `${label} #${id}` });
          }}
          className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
        >
          <Ban className="w-3 h-3" aria-hidden="true" />
          <span>Bekor</span>
        </button>
      )}
    </div>
  );

  return (
    <section className="surface-card">
      <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#CBD5E1] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <div>
            <h2 className="font-bold text-[13.5px] text-slate-900">
              {titleMap[viewKey]} ({data?.count ?? 0})
            </h2>
            {onOpenDoc && (
              <p className="text-[11px] text-slate-500">
                Hujjatga kirish uchun qatorni ikki marta bosing yoki <strong>Ochish</strong> tugmasini bosing.
              </p>
            )}
          </div>
          {subHeader}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              id="desk-recent-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Jadval yozuvlaridan qidirish"
              placeholder="Qidirish (nom, nakladnoy, izoh)..."
              className="excel-input text-[12px] pl-8 py-1 w-full bg-white"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-700 cursor-pointer">
            <input
              id="desk-recent-show-cancelled"
              name="desk_show_cancelled"
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => {
                setPage(1);
                setShowCancelled(e.target.checked);
              }}
            />
            <span>Bekor qilinganlar</span>
          </label>
          {onCreateNew && (
            <button
              type="button"
              onClick={onCreateNew}
              className="excel-btn-primary text-[12px] py-1"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Yangi hujjat</span>
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        {drafts.length > 0 && (
          <div className="px-3.5 py-2 bg-amber-50/70 border-b border-amber-200 flex flex-wrap items-center gap-2 text-[12px]">
            <span className="font-bold text-amber-900">Qoralamalar ({drafts.length}):</span>
            {drafts.map((dg) => (
              <button
                key={dg.id}
                type="button"
                onClick={() => onOpenGroupDoc?.(dg.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] border border-amber-300 bg-white hover:bg-amber-100 text-amber-950 font-medium text-[11.5px]"
              >
                <span className="font-mono font-bold">{dg.doc_number}</span>
                <span>· {dg.date}</span>
                {dg.project_name && <span>· {dg.project_name}</span>}
                <span className="text-slate-500">({dg.rows_count} qator)</span>
              </button>
            ))}
          </div>
        )}
        {viewKey === "income" && (() => {
          const list = rows as MaterialIncome[];
          const active = list.filter((r) => !r.is_cancelled);
          const sumTot = active.reduce((a, b) => a + Number(b.total_price_uzs), 0);
          const sumPaid = active.reduce((a, b) => a + Number(b.total_paid_uzs), 0);
          const sumDebt = active.reduce((a, b) => a + Number(b.debt_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Material" field="material__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Yetkazib beruvchi" field="supplier__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Miqdor" field="quantity" ordering={ordering} onSort={handleSort} align="right" />
                  <SortableTh label="Narx" field="unit_price" ordering={ordering} onSort={handleSort} align="right" />
                  <SortableTh label="Jami (UZS)" field="total_price_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th className="text-right">To&apos;langan</th>
                  <th className="text-right">Qarz</th>
                  <th>Nakladnoy / Usul</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={12} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={12} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id, r.doc_group)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td className="font-medium">{r.material_name}</td>
                    <td>{r.supplier_name}</td>
                    <td className="num-cell">
                      {formatMovementQty(r)}
                      {r.size_spec ? ` · ${r.size_spec}` : ""}
                    </td>
                    <td className="num-cell">
                      {r.input_unit && r.input_unit !== r.material_unit && r.input_unit_price
                        ? `${formatMoney(r.input_unit_price)} ${r.currency}/${r.input_unit}`
                        : `${formatMoney(r.unit_price)} ${r.currency}`}
                    </td>
                    <td className="num-cell font-semibold">{formatMoney(r.total_price_uzs)}</td>
                    <td className="num-cell text-[#15803D] font-semibold">{formatMoney(r.total_paid_uzs)}</td>
                    <td className="num-cell text-[#B91C1C] font-semibold">{formatMoney(r.debt_uzs)}</td>
                    <td className="text-[11.5px] whitespace-nowrap">
                      {r.invoice_number ? `№ ${r.invoice_number} · ` : ""}{paymentMethodLabel(r.payment_method)}
                    </td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/warehouse/incomes/${r.id}/cancel/`, r.material_name, r.doc_group, r.doc_number)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={7}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell">{formatMoney(sumTot)}</td>
                    <td className="num-cell text-[#15803D]">{formatMoney(sumPaid)}</td>
                    <td className="num-cell text-[#B91C1C]">{formatMoney(sumDebt)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "expense" && (() => {
          const list = rows as MaterialExpense[];
          const active = list.filter((r) => !r.is_cancelled);
          const sumCost = active.reduce((a, b) => a + Number(b.total_cost_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Material" field="material__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Miqdor" field="quantity" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Blok / Qavat</th>
                  <SortableTh label="Tan narxi (UZS)" field="total_cost_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Izoh</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id, r.doc_group)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td className="font-medium">{r.material_name}</td>
                    <td className="num-cell font-semibold">{formatMovementQty(r)}</td>
                    <td>{r.block_or_floor || "-"}</td>
                    <td className="num-cell">{formatMoney(r.total_cost_uzs)}</td>
                    <td className="text-[12px] text-slate-600">{r.notes || "-"}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/warehouse/expenses/${r.id}/cancel/`, r.material_name, r.doc_group, r.doc_number)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={6}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell">{formatMoney(sumCost)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "transfer" && (() => {
          const list = rows as MaterialTransfer[];
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Qaysi obyektdan" field="from_project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Qaysi obyektga" field="to_project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Material" field="material__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Miqdor" field="quantity" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Izoh</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={8} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={8} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id, r.doc_group)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.from_project_name}</td>
                    <td className="font-semibold text-[#107C41]">{r.to_project_name}</td>
                    <td className="font-medium">{r.material_name}</td>
                    <td className="num-cell">{formatMovementQty(r)}</td>
                    <td className="text-[12px] text-slate-600">{r.notes || "-"}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/warehouse/transfers/${r.id}/cancel/`, r.material_name, r.doc_group, r.doc_number)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          );
        })()}

        {viewKey === "payment" && (() => {
          const list = rows as SupplierPayment[];
          const sum = list.filter((r) => !r.is_cancelled).reduce((a, b) => a + Number(b.amount_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Yetkazib beruvchi" field="supplier__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Kategoriya" field="category__name" ordering={ordering} onSort={handleSort} />
                  <th>Usul</th>
                  <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Izoh</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id, r.doc_group)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td className="font-medium">{r.supplier_name}</td>
                    <td>{r.category_name}</td>
                    <td>{paymentMethodLabel(r.payment_method)}</td>
                    <td className="num-cell font-semibold text-[#15803D]">{formatMoney(r.amount_uzs)}</td>
                    <td className="text-[12px] text-slate-600">{r.notes || "-"}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/finance/supplier-payments/${r.id}/cancel/`, r.supplier_name, r.doc_group, r.doc_number)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={6}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell text-[#15803D]">{formatMoney(sum)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "payroll:payroll" && (() => {
          const list = rows as WorkerPayroll[];
          const active = list.filter((r) => !r.is_cancelled);
          const sAcc = active.reduce((a, b) => a + Number(b.accrued_amount_uzs), 0);
          const sPaid = active.reduce((a, b) => a + Number(b.paid_amount_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Ishchi / Brigada" field="worker_or_brigade_name" ordering={ordering} onSort={handleSort} />
                  <th>Bajarilgan ish</th>
                  <SortableTh label="Hisoblangan" field="accrued_amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <SortableTh label="Berilgan" field="paid_amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th className="text-right">Qarz</th>
                  <th>Usul</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={10} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={10} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id, r.doc_group)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td className="font-medium">{r.worker_or_brigade_name}</td>
                    <td>{r.work_description || "-"}</td>
                    <td className="num-cell">{formatMoney(r.accrued_amount_uzs)}</td>
                    <td className="num-cell font-semibold text-[#15803D]">{formatMoney(r.paid_amount_uzs)}</td>
                    <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(r.debt_uzs)}</td>
                    <td>{paymentMethodLabel(r.payment_method)}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/finance/payroll/${r.id}/cancel/`, r.worker_or_brigade_name, r.doc_group, r.doc_number)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={5}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell">{formatMoney(sAcc)}</td>
                    <td className="num-cell text-[#15803D]">{formatMoney(sPaid)}</td>
                    <td className="num-cell text-[#B91C1C]">{formatMoney(sAcc - sPaid)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "payroll:extra" && (() => {
          const list = rows as ProjectExpense[];
          const sum = list.filter((r) => !r.is_cancelled).reduce((a, b) => a + Number(b.amount_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Xarajat turi" field="category" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Nomi" field="title" ordering={ordering} onSort={handleSort} />
                  <th>Usul</th>
                  <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Izoh</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id, r.doc_group)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td>{r.category_display}</td>
                    <td className="font-medium">{r.title}</td>
                    <td>{paymentMethodLabel(r.payment_method)}</td>
                    <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(r.amount_uzs)}</td>
                    <td className="text-[12px] text-slate-600">{r.notes || "-"}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/finance/expenses/${r.id}/cancel/`, r.title, r.doc_group, r.doc_number)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={6}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell text-[#B91C1C]">{formatMoney(sum)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "housing:house_purchase" && (() => {
          const list = rows as HousePurchase[];
          const active = list.filter((r) => !r.is_cancelled);
          const sAgr = active.reduce((a, b) => a + Number(b.agreed_price_uzs), 0);
          const sPaid = active.reduce((a, b) => a + Number(b.paid_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Uy egasi" field="owner_name" ordering={ordering} onSort={handleSort} />
                  <th>Manzil</th>
                  <SortableTh label="Kelishilgan" field="agreed_price_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <SortableTh label="To'langan" field="paid_uzs_agg" ordering={ordering} onSort={handleSort} align="right" />
                  <th className="text-right">Qarz</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td className="font-medium">{r.owner_name}</td>
                    <td>{r.house_address}</td>
                    <td className="num-cell">{formatMoney(r.agreed_price_uzs)}</td>
                    <td className="num-cell font-semibold text-[#15803D]">{formatMoney(r.paid_uzs)}</td>
                    <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(r.debt_uzs)}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/finance/house-purchases/${r.id}/cancel/`, r.owner_name)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={5}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell">{formatMoney(sAgr)}</td>
                    <td className="num-cell text-[#15803D]">{formatMoney(sPaid)}</td>
                    <td className="num-cell text-[#B91C1C]">{formatMoney(sAgr - sPaid)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "housing:house_payment" && (() => {
          const list = rows as HousePurchasePayment[];
          const sum = list.filter((r) => !r.is_cancelled).reduce((a, b) => a + Number(b.amount_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Uy egasi / Manzil" field="house_purchase__owner_name" ordering={ordering} onSort={handleSort} />
                  <th>Usul</th>
                  <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Izoh</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={8} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={8} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td className="font-medium">{r.owner_name} — {r.house_address}</td>
                    <td>{paymentMethodLabel(r.payment_method)}</td>
                    <td className="num-cell font-semibold text-[#15803D]">{formatMoney(r.amount_uzs)}</td>
                    <td className="text-[12px] text-slate-600">{r.notes || "-"}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/finance/house-purchase-payments/${r.id}/cancel/`, r.owner_name)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={5}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell text-[#15803D]">{formatMoney(sum)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "housing:allowance" && (() => {
          const list = rows as ApartmentAllowance[];
          const sum = list.filter((r) => !r.is_cancelled).reduce((a, b) => a + Number(b.amount_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Oluvchi" field="recipient_name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Qaysi oy" field="period_month" ordering={ordering} onSort={handleSort} />
                  <th>Usul</th>
                  <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Izoh</th>
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td className="font-medium">{r.recipient_name}</td>
                    <td>{r.period_month || "-"}</td>
                    <td>{paymentMethodLabel(r.payment_method)}</td>
                    <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(r.amount_uzs)}</td>
                    <td className="text-[12px] text-slate-600">{r.notes || "-"}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/finance/apartment-allowances/${r.id}/cancel/`, r.recipient_name)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={6}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell text-[#B91C1C]">{formatMoney(sum)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}

        {viewKey === "revenue" && (() => {
          const list = rows as ProjectRevenue[];
          const sum = list.filter((r) => !r.is_cancelled).reduce((a, b) => a + Number(b.amount_uzs), 0);
          return (
            <table className="excel-table">
              <thead>
                <tr>
                  <th>№</th>
                  <SortableTh label="Sana" field="date" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="Manba" field="source_type" ordering={ordering} onSort={handleSort} />
                  <SortableTh label="To'lovchi" field="payer_name" ordering={ordering} onSort={handleSort} />
                  <th>Kvartira / Shartnoma</th>
                  <th>Usul</th>
                  <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={handleSort} align="right" />
                  <th>Holat</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yuklanmoqda...</td></tr>}
                {!isLoading && list.length === 0 && <tr><td colSpan={9} className="text-center py-5 text-slate-500">Yozuvlar topilmadi</td></tr>}
                {list.map((r, i) => (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedIdx(i)}
                    onDoubleClick={() => onOpenDoc?.(r.id, r.doc_group)}
                    className={`${onOpenDoc ? "cursor-pointer " : ""}${safeSelectedIdx === i ? "row-selected " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                  >
                    <td className="excel-row-num">{(page - 1) * 25 + i + 1}</td>
                    <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                    <td>{r.project_name}</td>
                    <td>{r.source_type_display}</td>
                    <td className="font-medium">{r.payer_name}</td>
                    <td>{r.apartment_info || "-"}</td>
                    <td>{paymentMethodLabel(r.payment_method)}</td>
                    <td className="num-cell font-semibold text-[#15803D]">{formatMoney(r.amount_uzs)}</td>
                    <td>{renderCancelBtn(r.id, r.is_cancelled, r.cancel_reason, `/finance/revenues/${r.id}/cancel/`, r.payer_name, r.doc_group, r.doc_number)}</td>
                  </tr>
                ))}
              </tbody>
              {list.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={7}>SAHIFA JAMI (faol):</td>
                    <td className="num-cell text-[#15803D]">{formatMoney(sum)}</td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          );
        })()}
      </div>

      <PaginationBar page={page} pageSize={25} totalCount={data?.count ?? 0} onPageChange={setPage} />

      <CancelModal
        open={Boolean(cancelTarget)}
        title={cancelTarget?.title ?? ""}
        loading={cancelMut.isPending}
        error={cancelErr}
        onClose={() => setCancelTarget(null)}
        onConfirm={(reason) => {
          if (cancelTarget) cancelMut.mutate({ ep: cancelTarget.endpoint, reason });
        }}
      />
    </section>
  );
}
