import { Printer, X } from "lucide-react";
import { formatMoney } from "../../utils/format";

export interface DocPrintPayload {
  title: string;
  docNumber: string;
  date: string;
  projectName: string;
  statusLabel: string;
  companyName?: string;
  companyInn?: string;
  companyPhone?: string;
  notes?: string;
  headers: string[];
  rows: (string | number)[][];
  totalLabel?: string;
  totalAmount?: number;
  createdByName?: string;
}

export function DocPrintModal({
  payload,
  onClose,
}: {
  payload: DocPrintPayload | null;
  onClose: () => void;
}) {
  if (!payload) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Hujjatni chop etish"
      className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 no-print-overlay"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white rounded-[6px] border border-[#CBD5E1] shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#CBD5E1] flex items-center justify-between no-print">
          <div className="font-bold text-[13.5px] text-slate-900">
            1C Bosma shakl (Pechatnaya forma) — {payload.docNumber}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="excel-btn-primary text-[12px]"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Chop etish / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Yopish"
              className="p-1 rounded hover:bg-slate-200 text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div id="print-area" className="p-6 overflow-y-auto text-[12.5px] text-slate-900 space-y-4">
          <div className="flex items-start justify-between border-b-2 border-slate-800 pb-3">
            <div>
              <div className="text-[16px] font-bold">{payload.companyName || "BinoHisob"}</div>
              {payload.companyInn && <div className="text-[11px] text-slate-600">STIR/INN: {payload.companyInn}</div>}
              {payload.companyPhone && <div className="text-[11px] text-slate-600">Tel: {payload.companyPhone}</div>}
            </div>
            <div className="text-right">
              <div className="text-[15px] font-bold uppercase">{payload.title}</div>
              <div className="text-[12px] font-semibold">
                Hujjat № {payload.docNumber} · Sana: {payload.date}
              </div>
              <div className="text-[11px] text-slate-600">Holat: {payload.statusLabel}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[12px]">
            <div>
              <strong>Obyekt / Loyiha:</strong> {payload.projectName || "-"}
            </div>
            <div className="text-right">
              <strong>Izoh:</strong> {payload.notes || "-"}
            </div>
          </div>

          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-400 px-2 py-1.5 text-left w-8">№</th>
                {payload.headers.map((h) => (
                  <th key={h} className="border border-slate-400 px-2 py-1.5 text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {payload.rows.map((r, i) => (
                <tr key={i}>
                  <td className="border border-slate-300 px-2 py-1 text-center">{i + 1}</td>
                  {r.map((cell, ci) => (
                    <td key={ci} className="border border-slate-300 px-2 py-1 tabular-nums">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {payload.totalAmount !== undefined && (
              <tfoot>
                <tr className="bg-slate-50 font-bold">
                  <td colSpan={payload.headers.length} className="border border-slate-400 px-2 py-1.5 text-right">
                    {payload.totalLabel || "JAMI:"}
                  </td>
                  <td className="border border-slate-400 px-2 py-1.5 text-right tabular-nums">
                    {formatMoney(payload.totalAmount)} so&apos;m
                  </td>
                </tr>
              </tfoot>
            )}
          </table>

          <div className="pt-8 grid grid-cols-2 gap-8 text-[12px]">
            <div>
              Tuzdi / Topshirdi: <strong>{payload.createdByName || "________________"}</strong>
              <div className="mt-5 border-t border-slate-400 w-48 text-[10.5px] text-slate-500">Imzo</div>
            </div>
            <div>
              Qabul qildi / Tasdiqladi: _________________________________
              <div className="mt-5 border-t border-slate-400 w-48 text-[10.5px] text-slate-500">Imzo</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
