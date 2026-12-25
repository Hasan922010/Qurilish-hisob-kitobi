import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Calculator, Minus, Plus, Search } from "lucide-react";
import { apiClient } from "../api/client";
import { MaterialCardsGrid } from "../components/MaterialCardsGrid";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { formatMoney } from "../utils/format";
import type { DashboardResponse, MaterialCard } from "../types";

type HubFilter = "all" | "debt" | "in_stock";

export function MaterialsHubPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<HubFilter>("all");

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";

  const { data, isLoading, isError, refetch } = useQuery<DashboardResponse>({
    queryKey: ["dashboard", selectedProjectId, "", ""],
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
      {isError && (
        <div role="alert" className="surface-card border-red-300 bg-red-50 text-red-800 px-3.5 py-2.5 text-[13px] flex items-center justify-between gap-2">
          <span>Kategoriyalar ro&apos;yxatini yuklashda xatolik yuz berdi.</span>
          <button type="button" onClick={() => refetch()} className="excel-btn-secondary text-[12px]">
            Qayta yuklash
          </button>
        </div>
      )}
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
          <MaterialCardsGrid items={filtered} />
        )}
      </section>
    </div>
  );
}
