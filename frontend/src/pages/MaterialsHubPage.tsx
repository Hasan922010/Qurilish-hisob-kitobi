import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Plus, Search } from "lucide-react";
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
              Jami {allMaterials.length} ta material kategoriyasi — batafsil jadvalni ko&apos;rish uchun istalgan qatorni bosing.
            </p>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => navigate("/operator-desk?tab=income")}
              className="excel-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Yangi kirim</span>
            </button>
          )}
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

      {/* Main Excel Summary Table */}
      <div className="surface-card overflow-x-auto">
        <table className="excel-table">
          <thead>
            <tr>
              <th>№</th>
              <th>Mahsulot / Kategoriya</th>
              <th className="text-right">Olib kelingan</th>
              <th className="text-right">Sarflangan</th>
              <th className="text-right">Omborda qoldiq</th>
              <th className="text-right">Jami summa (UZS)</th>
              <th className="text-right">Berilgan (UZS)</th>
              <th className="text-right">Qarz (UZS)</th>
              <th className="text-right">Jadval</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={9} className="text-center py-6 text-gray-600">
                  Yuklanmoqda...
                </td>
              </tr>
            )}
            {!isLoading && filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="text-center py-6 text-gray-600">
                  Mos keluvchi material topilmadi
                </td>
              </tr>
            )}
            {filtered.map((m, idx) => {
              const debtNum = Number(m.debt_uzs);
              return (
                <tr key={m.code}>
                  <td className="tabular-nums text-gray-600">{idx + 1}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => navigate(m.route)}
                      className="text-left font-semibold text-gray-900 hover:text-[#107C41] hover:underline"
                    >
                      {m.title}
                    </button>
                    {m.size_specs.length > 0 && (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {m.size_specs.map((sp) => (
                          <span
                            key={sp.size_spec}
                            className="px-1 py-0.2 bg-[#F3F4F6] border border-[#D1D5DB] text-[10px] tabular-nums text-gray-700"
                          >
                            {sp.size_spec}: {formatQty(sp.quantity)}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="num-cell">
                    {formatQty(m.total_quantity)} {m.unit_label}
                    {m.secondary_unit_label && Number(m.secondary_quantity) > 0 && (
                      <div className="text-[11px] text-gray-600">
                        ({formatQty(m.secondary_quantity)} {m.secondary_unit_label})
                      </div>
                    )}
                  </td>
                  <td className="num-cell">
                    {formatQty(m.used_quantity)} {m.unit_label}
                  </td>
                  <td className="num-cell font-semibold text-[#107C41]">
                    {formatQty(m.remaining_quantity)} {m.unit_label}
                  </td>
                  <td className="num-cell font-medium">{formatMoney(m.total_cost_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">{formatMoney(m.paid_uzs)}</td>
                  <td className={`num-cell font-semibold ${debtNum > 0 ? "text-[#B91C1C]" : "text-gray-700"}`}>
                    {formatMoney(m.debt_uzs)}
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => navigate(m.route)}
                      className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[12px] font-medium text-[#107C41] hover:bg-emerald-50 border border-transparent hover:border-[#107C41]/30"
                    >
                      <span>Ochish</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5}>JAMI ({filtered.length} ta kategoriya):</td>
              <td className="num-cell">{formatMoney(sumCost)}</td>
              <td className="num-cell text-[#15803D]">{formatMoney(sumPaid)}</td>
              <td className="num-cell text-[#B91C1C]">{formatMoney(sumDebt)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
