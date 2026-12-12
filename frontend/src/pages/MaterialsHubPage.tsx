import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Calculator, Minus, Package, Plus, Search } from "lucide-react";
import { apiClient } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, formatQty } from "../utils/format";
import type { DashboardResponse, MaterialCard } from "../types";

type HubFilter = "all" | "debt" | "in_stock";

export function MaterialsHubPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<HubFilter>("all");

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";

  const { data, isLoading } = useQuery<DashboardResponse>({
    queryKey: ["dashboard", selectedProjectId],
    queryFn: async () => {
      const params = selectedProjectId ? { project: selectedProjectId } : {};
      return (await apiClient.get("/finance/dashboard/", { params })).data;
    },
  });

  const allMaterials = useMemo(
    () => (data?.cards ?? []).filter((c): c is MaterialCard => c.kind === "material"),
    [data]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMaterials.filter((m) => {
      if (q && !m.title.toLowerCase().includes(q) && !m.code.toLowerCase().includes(q)) {
        return false;
      }
      if (filter === "debt" && Number(m.debt_uzs) <= 0) return false;
      if (filter === "in_stock" && Number(m.remaining_quantity) <= 0) return false;
      return true;
    });
  }, [allMaterials, search, filter]);

  const sumCost = filtered.reduce((acc, m) => acc + Number(m.total_cost_uzs), 0);
  const sumPaid = filtered.reduce((acc, m) => acc + Number(m.paid_uzs), 0);
  const sumDebt = filtered.reduce((acc, m) => acc + Number(m.debt_uzs), 0);

  return (
    <div className="space-y-3">
      {/* Header + Toolbar */}
      <div className="surface-card p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-[16px] font-bold text-gray-900">
              Qurilish mahsulotlari — Barcha kategoriyalar
            </h1>
            <p className="text-[11px] text-gray-600">
              Jami {allMaterials.length} ta material kategoriyasi — batafsil jadvalni ko&apos;rish uchun istalgan kartani bosing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigate("/calculator")}
              className="excel-btn-secondary"
            >
              <Calculator className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>Kalkulyator</span>
            </button>
            {canWrite && (
              <>
                <button
                  type="button"
                  onClick={() => navigate("/operator-desk?tab=income&mode=form")}
                  className="excel-btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Yangi kirim</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/operator-desk?tab=expense&mode=form")}
                  className="excel-btn-secondary text-[#B91C1C] border-red-200 hover:bg-red-50"
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Yangi chiqim</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Search + Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5E7EB]">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              id="materials-hub-search"
              name="materials_search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Material kategoriyasini qidirish"
              placeholder="Beton, Temir, Plita, Sement qidirish..."
              className="excel-input text-[12px] pl-8 w-full"
            />
          </div>
          <div className="flex items-center gap-1" role="tablist" aria-label="Material filtri">
            {(
              [
                ["all", `Hammasi (${allMaterials.length})`],
                ["debt", "Qarzi borlar"],
                ["in_stock", "Omborda qoldig'i bor"],
              ] as [HubFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={filter === key ? "excel-btn-primary" : "excel-btn-secondary"}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4 Compact Totals Cells */}
      <div className="surface-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0]">
        <div className="p-2.5">
          <div className="text-[11px] text-gray-600 uppercase">Kategoriyalar</div>
          <div className="text-[15px] font-bold text-gray-900 tabular-nums mt-0.5">
            {filtered.length} ta
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-600 uppercase">Jami xarid (UZS)</div>
          <div className="text-[15px] font-bold text-gray-900 tabular-nums mt-0.5">
            {formatMoney(sumCost)}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-600 uppercase">Berilgan pullar (UZS)</div>
          <div className="text-[15px] font-bold text-[#15803D] tabular-nums mt-0.5">
            {formatMoney(sumPaid)}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-600 uppercase">Umumiy qarz (UZS)</div>
          <div className={`text-[15px] font-bold tabular-nums mt-0.5 ${sumDebt > 0 ? "text-[#B91C1C]" : "text-gray-800"}`}>
            {formatMoney(sumDebt)}
          </div>
        </div>
      </div>

      {/* Material Categories Card Grid (same style as Dashboard sectionCards) */}
      <section className="surface-card">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <h2 className="font-bold text-[13px] text-slate-900">
            Qurilish mahsulotlari bo&apos;yicha jamlanma ({filtered.length} ta kategoriya)
          </h2>
          <span className="text-[11px] text-slate-600">Batafsil ko&apos;rish uchun bosing</span>
        </div>

        {isLoading ? (
          <div className="p-6 text-center text-[13px] text-slate-600">Yuklanmoqda...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-slate-600">Mos keluvchi material topilmadi</div>
        ) : (
          <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filtered.map((m) => {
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
                          <div className="font-semibold text-[13px] text-slate-900 truncate">
                            {m.title}
                          </div>
                          <div className="text-[11px] text-slate-600 truncate">
                            Olib kelingan: {formatQty(m.total_quantity)} {m.unit_label} · Sarf: {formatQty(m.used_quantity)} {m.unit_label}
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
                        {m.secondary_unit_label && Number(m.secondary_quantity) > 0
                          ? ` (${formatQty(m.secondary_quantity)} ${m.secondary_unit_label})`
                          : ""}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Jami xarid:</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatMoney(m.total_cost_uzs)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Berilgan:</span>
                      <span className="font-semibold text-[#15803D] tabular-nums">
                        {formatMoney(m.paid_uzs)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Qarz:</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          debtNum > 0 ? "text-[#B91C1C]" : "text-slate-600"
                        }`}
                      >
                        {formatMoney(m.debt_uzs)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
