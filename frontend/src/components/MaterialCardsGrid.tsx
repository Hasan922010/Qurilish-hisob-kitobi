import { useNavigate } from "react-router-dom";
import { ArrowRight, Package } from "lucide-react";
import { formatMoney, formatQty } from "../utils/format";
import type { MaterialCard } from "../types";

export function MaterialCardsGrid({ items }: { items: MaterialCard[] }) {
  const navigate = useNavigate();
  return (
    <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {items.map((m) => {
        const debtNum = Number(m.debt_uzs);
        return (
          <button
            key={m.code}
            type="button"
            onClick={() => navigate(m.route)}
            className="text-left rounded-[6px] border border-[#E2E8F0] bg-white p-3 hover:border-[#107C41] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#107C41] transition-colors flex flex-col justify-between gap-2"
          >
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-[5px] bg-[#ECFDF5] text-[#107C41] flex items-center justify-center shrink-0">
                    <Package className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-[13px] text-slate-900 truncate">{m.title}</div>
                    <div className="text-[11px] text-slate-600 truncate">
                      Olib kelingan: {formatQty(m.total_quantity)} {m.unit_label}
                      {Number(m.total_meters) > 0 ? ` (${formatQty(m.total_meters)} m)` : ""} · Sarf:{" "}
                      {formatQty(m.used_quantity)} {m.unit_label}
                      {Number(m.used_meters) > 0 ? ` (${formatQty(m.used_meters)} m)` : ""}
                    </div>
                  </div>
                </div>
                <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-1" aria-hidden="true" />
              </div>

              {m.size_specs.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {m.size_specs.map((sp) => (
                    <span
                      key={sp.size_spec}
                      className="px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#CBD5E1] text-[10px] tabular-nums text-slate-700"
                    >
                      {sp.size_spec}: {formatQty(sp.quantity)}
                      {Number(sp.meters) > 0 ? ` (${formatQty(sp.meters)} m)` : ""}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#E2E8F0] space-y-1 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Omborda qoldiq:</span>
                <span className="font-bold text-[#107C41] tabular-nums">
                  {formatQty(m.remaining_quantity)} {m.unit_label}
                  {Number(m.remaining_meters) > 0
                    ? ` (${formatQty(m.remaining_meters)} m)`
                    : m.secondary_unit_label && Number(m.secondary_quantity) > 0
                    ? ` (${formatQty(m.secondary_quantity)} ${m.secondary_unit_label})`
                    : ""}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Jami xarid:</span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatMoney(m.total_cost_uzs)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Berilgan:</span>
                <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(m.paid_uzs)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">{debtNum < 0 ? "Avans:" : "Qarz:"}</span>
                <span
                  className={`font-semibold tabular-nums ${
                    debtNum > 0 ? "text-[#B91C1C]" : debtNum < 0 ? "text-[#107C41]" : "text-slate-600"
                  }`}
                >
                  {formatMoney(Math.abs(debtNum))}
                </span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
