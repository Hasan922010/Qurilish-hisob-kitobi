import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, RefreshCw } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, formatQty } from "../utils/format";
import type { DashboardCard, DashboardResponse } from "../types";

export function DashboardPage() {
  const navigate = useNavigate();
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const wsConnected = useUIStore((s) => s.wsConnected);

  const { data, isLoading, refetch } = useQuery<DashboardResponse>({
    queryKey: ["dashboard", selectedProjectId],
    queryFn: async () => {
      const params = selectedProjectId ? { project: selectedProjectId } : {};
      return (await apiClient.get("/finance/dashboard/", { params })).data;
    },
  });

  const cards = data?.cards ?? [];
  const opshiyCard = cards.find((c) => c.kind === "finance_total");

  const renderCard = (card: DashboardCard) => {
    if (card.kind === "material") {
      const debtNum = Number(card.debt_uzs);
      return (
        <button
          key={card.code}
          type="button"
          onClick={() => navigate(card.route)}
          className="text-left bg-white border border-[#D1D5DB] hover:border-[#107C41] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#107C41] flex flex-col justify-between transition-colors"
        >
          {/* Card Header + Quantity */}
          <div className="px-2.5 py-2 bg-[#F3F4F6] border-b border-[#D1D5DB]">
            <div className="font-bold text-[13px] text-gray-900 truncate">{card.title}</div>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-1 text-[12px]">
              <span className="font-semibold text-gray-900 tabular-nums">
                {formatQty(card.total_quantity)} {card.unit_label}
                {card.secondary_unit_label && Number(card.secondary_quantity) > 0
                  ? ` / ${formatQty(card.secondary_quantity)} ${card.secondary_unit_label}`
                  : ""}
              </span>
              <span className="text-[11px] text-gray-600 tabular-nums">
                Qoldiq: <strong>{formatQty(card.remaining_quantity)}</strong>
              </span>
            </div>
            {card.size_specs.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {card.size_specs.map((sp) => (
                  <span
                    key={sp.size_spec}
                    className="px-1.5 py-0.5 bg-white border border-[#D1D5DB] text-[10px] tabular-nums text-gray-700"
                  >
                    {sp.size_spec}: {formatQty(sp.quantity)}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Split bottom cells: Berilgan pullar | Qarz */}
          <div className="grid grid-cols-2 divide-x divide-[#D1D5DB] bg-white">
            <div className="px-2 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-gray-500">Berilgan pullar</div>
              <div className="text-[12px] font-semibold text-[#15803D] text-right tabular-nums mt-0.5">
                {formatMoney(card.paid_uzs)}
              </div>
            </div>
            <div className="px-2 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-gray-500">Qarz</div>
              <div
                className={`text-[12px] font-semibold text-right tabular-nums mt-0.5 ${
                  debtNum > 0 ? "text-[#B91C1C]" : "text-gray-700"
                }`}
              >
                {formatMoney(card.debt_uzs)}
              </div>
            </div>
          </div>
        </button>
      );
    }

    if (card.kind === "extra_expense") {
      return (
        <button
          key={card.code}
          type="button"
          onClick={() => navigate(card.route)}
          className="text-left bg-white border border-[#D1D5DB] hover:border-[#107C41] flex flex-col justify-between"
        >
          <div className="px-2.5 py-2 bg-[#F3F4F6] border-b border-[#D1D5DB]">
            <div className="font-bold text-[13px] text-gray-900">{card.title}</div>
            <div className="text-[11px] text-gray-500 mt-0.5">Texnika, transport, kommunal va boshqa</div>
          </div>
          <div className="px-2.5 py-3 flex items-baseline justify-between">
            <span className="text-[11px] text-gray-500">Jami summa:</span>
            <span className="text-[15px] font-bold text-gray-900 tabular-nums">
              {formatMoney(card.total_uzs)} so&apos;m
            </span>
          </div>
        </button>
      );
    }

    if (card.kind === "payroll") {
      const debtNum = Number(card.debt_uzs);
      return (
        <button
          key={card.code}
          type="button"
          onClick={() => navigate(card.route)}
          className="text-left bg-white border border-[#D1D5DB] hover:border-[#107C41] flex flex-col justify-between"
        >
          <div className="px-2.5 py-2 bg-[#F3F4F6] border-b border-[#D1D5DB]">
            <div className="font-bold text-[13px] text-gray-900">{card.title}</div>
            <div className="text-[11px] text-gray-600 mt-0.5 tabular-nums">
              Hisoblangan: <strong>{formatMoney(card.accrued_uzs)}</strong>
            </div>
          </div>
          <div className="grid grid-cols-2 divide-x divide-[#D1D5DB]">
            <div className="px-2 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-gray-500">Berilgan pullar</div>
              <div className="text-[12px] font-semibold text-[#15803D] text-right tabular-nums mt-0.5">
                {formatMoney(card.paid_uzs)}
              </div>
            </div>
            <div className="px-2 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-gray-500">Qarz</div>
              <div
                className={`text-[12px] font-semibold text-right tabular-nums mt-0.5 ${
                  debtNum > 0 ? "text-[#B91C1C]" : "text-gray-700"
                }`}
              >
                {formatMoney(card.debt_uzs)}
              </div>
            </div>
          </div>
        </button>
      );
    }

    if (card.kind === "finance_total") {
      const net = Number(card.net_balance_uzs);
      return (
        <button
          key={card.code}
          type="button"
          onClick={() => navigate(card.route)}
          className="text-left bg-white border-2 border-[#107C41] flex flex-col justify-between"
        >
          <div className="px-2.5 py-1.5 bg-[#107C41] text-white font-bold text-[13px]">
            {card.title}
          </div>
          <div className="px-2.5 py-1.5 space-y-1 text-[12px]">
            <div className="flex justify-between gap-2">
              <span className="text-gray-600">Jami xarajat:</span>
              <span className="font-semibold text-[#B91C1C] tabular-nums">{formatMoney(card.total_expense_uzs)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-600">Yig&apos;ilgan pul:</span>
              <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(card.total_revenue_uzs)}</span>
            </div>
            <div className="flex justify-between gap-2 pt-1 border-t border-[#E5E7EB]">
              <span className="font-semibold text-gray-800">Sof qoldiq:</span>
              <span className={`font-bold tabular-nums ${net >= 0 ? "text-[#15803D]" : "text-[#B91C1C]"}`}>
                {formatMoney(card.net_balance_uzs)}
              </span>
            </div>
          </div>
        </button>
      );
    }

    // NAQD_PUL or SHOT_PUL
    const bal = Number(card.balance_uzs);
    return (
      <button
        key={card.code}
        type="button"
        onClick={() => navigate(card.route)}
        className="text-left bg-white border border-[#D1D5DB] hover:border-[#107C41] flex flex-col justify-between"
      >
        <div className="px-2.5 py-1.5 bg-[#F3F4F6] border-b border-[#D1D5DB] font-bold text-[13px] text-gray-900">
          {card.title}
        </div>
        <div className="px-2.5 py-1.5 space-y-1 text-[12px]">
          <div className="flex justify-between gap-2">
            <span className="text-gray-600">Chiqim (xarajat):</span>
            <span className="font-semibold text-[#B91C1C] tabular-nums">{formatMoney(card.expense_uzs)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-gray-600">Kirim (tushum):</span>
            <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(card.revenue_uzs)}</span>
          </div>
          <div className="flex justify-between gap-2 pt-1 border-t border-[#E5E7EB]">
            <span className="font-semibold text-gray-800">
              {card.kind === "finance_cash" ? "Kassa qoldig'i:" : "Shot qoldig'i:"}
            </span>
            <span className={`font-bold tabular-nums ${bal >= 0 ? "text-[#15803D]" : "text-[#B91C1C]"}`}>
              {formatMoney(card.balance_uzs)}
            </span>
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-4">
      {/* Page Title & Quick Cash Summary Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2">
        <div>
          <h1 className="text-[16px] font-bold text-gray-900">
            Asosiy Panel — Joriy ko&apos;rsatkichlar va umumiy statistika
          </h1>
          <div className="text-[11px] text-gray-600 mt-0.5 flex flex-wrap items-center gap-3">
            <span>Holat: {wsConnected ? "● Real-time ulangan" : "○ Qayta ulanmoqda"}</span>
            {data && (
              <>
                <span>
                  Bugungi xarajat ({data.today_date}):{" "}
                  <strong className="text-[#B91C1C] tabular-nums">
                    {formatMoney(data.today_expense_uzs)} so&apos;m
                  </strong>
                </span>
                {opshiyCard && opshiyCard.kind === "finance_total" && (
                  <span>
                    Yig&apos;ishtirilgan pul:{" "}
                    <strong className="text-[#15803D] tabular-nums">
                      {formatMoney(opshiyCard.total_revenue_uzs)} so&apos;m
                    </strong>{" "}
                    | Sof qoldiq:{" "}
                    <strong className="tabular-nums">{formatMoney(opshiyCard.net_balance_uzs)} so&apos;m</strong>
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => refetch()}
            className="excel-btn-secondary"
            title="Yangilash"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Yangilash</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadReport("excel", { report: "dashboard", project: selectedProjectId }, "asosiy_panel.xlsx")
            }
            className="excel-btn-primary"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadReport("pdf", { report: "dashboard", project: selectedProjectId }, "asosiy_panel.pdf")
            }
            className="excel-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* 4x4 Excel Grid (16 Cards) */}
      {isLoading ? (
        <div className="border border-[#D1D5DB] p-8 text-center text-gray-500">
          Ma&apos;lumotlar yuklanmoqda...
        </div>
      ) : (
        <section aria-label="16 ta asosiy ko'rsatkich kartasi" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
          {cards.map((card) => renderCard(card))}
        </section>
      )}

      {/* Bottom Split: Project Comparison Excel Table + Live Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
        {/* Project Comparison Table */}
        <section className="xl:col-span-2 border border-[#D1D5DB] bg-white">
          <div className="px-3 py-2 bg-[#F3F4F6] border-b border-[#D1D5DB] font-bold text-[13px] text-gray-900">
            Loyihalar solishtirma jadvali (UZS)
          </div>
          <div className="overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Kod</th>
                  <th>Loyiha nomi</th>
                  <th className="text-right">Byudjet</th>
                  <th className="text-right">Yig&apos;ilgan pul</th>
                  <th className="text-right">Jami xarajat</th>
                  <th className="text-right">Jami qarz</th>
                  <th className="text-right">Sof qoldiq</th>
                </tr>
              </thead>
              <tbody>
                {(data?.project_comparison ?? []).map((p) => {
                  const net = Number(p.net_balance_uzs);
                  return (
                    <tr key={p.id}>
                      <td className="font-mono text-[12px]">{p.code}</td>
                      <td className="font-medium">{p.name}</td>
                      <td className="num-cell">{formatMoney(p.budget_limit)}</td>
                      <td className="num-cell text-[#15803D] font-medium">{formatMoney(p.total_revenue_uzs)}</td>
                      <td className="num-cell">{formatMoney(p.total_expense_uzs)}</td>
                      <td className="num-cell text-[#B91C1C] font-medium">{formatMoney(p.total_debt_uzs)}</td>
                      <td className={`num-cell font-bold ${net >= 0 ? "text-[#15803D]" : "text-[#B91C1C]"}`}>
                        {formatMoney(p.net_balance_uzs)}
                      </td>
                    </tr>
                  );
                })}
                {(data?.project_comparison?.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center text-gray-500 py-4">
                      Loyihalar topilmadi
                    </td>
                  </tr>
                )}
              </tbody>
              {data && data.project_comparison.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={2}>JAMI:</td>
                    <td className="num-cell">
                      {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.budget_limit), 0))}
                    </td>
                    <td className="num-cell text-[#15803D]">
                      {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.total_revenue_uzs), 0))}
                    </td>
                    <td className="num-cell">
                      {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.total_expense_uzs), 0))}
                    </td>
                    <td className="num-cell text-[#B91C1C]">
                      {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.total_debt_uzs), 0))}
                    </td>
                    <td className="num-cell">
                      {formatMoney(data.project_comparison.reduce((a, b) => a + Number(b.net_balance_uzs), 0))}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        {/* Compact Real-Time Live Feed */}
        <section className="border border-[#D1D5DB] bg-white flex flex-col">
          <div className="px-3 py-2 bg-[#F3F4F6] border-b border-[#D1D5DB] flex items-center justify-between">
            <span className="font-bold text-[13px] text-gray-900">Real-Time Jonli Lenta</span>
            <span className="text-[11px] text-[#15803D] font-semibold">Oxirgi 15 amal</span>
          </div>
          <div className="divide-y divide-[#E5E7EB] max-h-80 overflow-y-auto">
            {(data?.recent_feed ?? []).map((item) => {
              const badge =
                item.action === "CANCEL"
                  ? "bg-red-50 text-[#B91C1C] border-[#B91C1C]"
                  : item.action === "TRANSFER"
                  ? "bg-blue-50 text-blue-800 border-blue-400"
                  : "bg-emerald-50 text-[#15803D] border-[#15803D]";
              return (
                <div key={item.id} className="px-3 py-2 text-[12px]">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className={`px-1.5 py-0.2 border text-[10px] font-semibold ${badge}`}>
                      {item.action === "CANCEL"
                        ? "BEKOR"
                        : item.action === "TRANSFER"
                        ? "KO'CHIRISH"
                        : "KIRITILDI"}
                    </span>
                    <span className="text-[10px] text-gray-500 tabular-nums">
                      {new Date(item.timestamp).toLocaleString("uz-UZ")}
                    </span>
                  </div>
                  <div className="text-gray-800 leading-snug">{item.summary}</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">Xodim: {item.user_name}</div>
                </div>
              );
            })}
            {(data?.recent_feed?.length ?? 0) === 0 && (
              <div className="p-4 text-center text-gray-500 text-[12px]">Hozircha harakatlar yo&apos;q</div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
