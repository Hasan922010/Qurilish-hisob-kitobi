import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, CopyPlus } from "lucide-react";
import { apiClient, extractErrorMessage } from "../../api/client";
import { CancelModal } from "../CancelModal";
import { useUIStore } from "../../store/useUIStore";
import { formatMoney, formatMovementQty, paymentMethodLabel } from "../../utils/format";
import type {
  ApartmentAllowance,
  HousePurchase,
  HousePurchasePayment,
  MaterialExpense,
  MaterialIncome,
  MaterialTransfer,
  PaymentMethod,
  ProjectExpense,
  ProjectRevenue,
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

export function DeskDocumentView({
  viewKey,
  docId,
  onBackToList,
  onCopyAsNew,
}: DeskDocumentViewProps) {
  const queryClient = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelErr, setCancelErr] = useState("");

  const endpoint = DESK_ENDPOINT_MAP[viewKey];

  const { data: doc, isLoading, isError, error } = useQuery<Record<string, unknown>>({
    queryKey: ["desk-doc", viewKey, docId],
    queryFn: async () => (await apiClient.get(`${endpoint}${docId}/`)).data,
    enabled: Boolean(endpoint && docId),
  });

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
