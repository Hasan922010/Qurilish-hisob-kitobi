import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Download, FileText, RefreshCw } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { formatMoney } from "../utils/format";
import type { DashboardResponse, FinanceMethodCard, FinanceTotalCard } from "../types";

export function DashboardPage() {
  const navigate = useNavigate();
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useUIStore((s) => s.setSelectedProjectId);

  const { data, isLoading, refetch } = useQuery<DashboardResponse>({
    queryKey: ["dashboard", selectedProjectId],
    queryFn: async () => {
      const params = selectedProjectId ? { project: selectedProjectId } : {};
      return (await apiClient.get("/finance/dashboard/", { params })).data;
    },
  });

  const cards = data?.cards ?? [];
  const totals = data?.summary_totals;
  const opshiyCard = cards.find((c): c is FinanceTotalCard => c.kind === "finance_total");
  const cashCard = cards.find((c): c is FinanceMethodCard => c.kind === "finance_cash");
  const bankCard = cards.find((c): c is FinanceMethodCard => c.kind === "finance_bank");

  const totalCostRow =
    Number(totals?.materials_total_cost_uzs ?? 0) +
    Number(totals?.payroll_accrued_uzs ?? 0) +
    Number(totals?.extra_expense_uzs ?? 0) +
    Number(totals?.houses_agreed_uzs ?? 0) +
    Number(totals?.apartment_allowance_uzs ?? 0);
  const totalPaidRow =
    Number(totals?.materials_paid_uzs ?? 0) +
    Number(totals?.payroll_paid_uzs ?? 0) +
    Number(totals?.extra_expense_uzs ?? 0) +
    Number(totals?.houses_paid_uzs ?? 0) +
    Number(totals?.apartment_allowance_uzs ?? 0);
  const totalDebtRow = Number(totals?.total_debt_uzs ?? 0);

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[18px] font-bold text-slate-900">Asosiy Panel</h1>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => refetch()} className="excel-btn-secondary">
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Yangilash</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadReport("excel", { report: "dashboard", project: selectedProjectId }, "asosiy_panel.xlsx")
            }
            className="excel-btn-primary"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadReport("pdf", { report: "dashboard", project: selectedProjectId }, "asosiy_panel.pdf")
            }
            className="excel-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* 4 Clean Executive KPI Cards (Hero Number + 2 Compact Lines) */}
      {isLoading ? (
        <div className="surface-card p-8 text-center text-slate-600">Ma&apos;lumotlar yuklanmoqda...</div>
      ) : (
        <section aria-label="Asosiy moliyaviy ko'rsatkichlar" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* 1. Opshiy sof qoldiq */}
          <button
            type="button"
            onClick={() => navigate("/monthly-charts")}
            className="surface-card text-left border-t-[3px] border-t-[#107C41] p-3 hover:border-[#107C41] transition-colors flex flex-col justify-between"
          >
            <div>
              <div className="text-[12px] font-semibold text-slate-600">Umumiy sof qoldiq (so&apos;m)</div>
              <div
                className={`text-[20px] font-bold tabular-nums mt-1 ${
                  Number(opshiyCard?.net_balance_uzs ?? 0) >= 0 ? "text-[#15803D]" : "text-[#B91C1C]"
                }`}
              >
                {formatMoney(opshiyCard?.net_balance_uzs)}
              </div>
            </div>
            <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] space-y-0.5 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Yig&apos;ilgan:</span>
                <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(opshiyCard?.total_revenue_uzs)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Xarajat:</span>
                <span className="font-semibold text-[#B91C1C] tabular-nums">{formatMoney(opshiyCard?.total_expense_uzs)}</span>
              </div>
            </div>
          </button>

          {/* 2. Naqd kassa */}
          <button
            type="button"
            onClick={() => navigate("/daily-expenses")}
            className="surface-card text-left p-3 hover:border-[#107C41] transition-colors flex flex-col justify-between"
          >
            <div>
              <div className="text-[12px] font-semibold text-slate-600">Naqd kassa qoldig&apos;i (so&apos;m)</div>
              <div
                className={`text-[20px] font-bold tabular-nums mt-1 ${
                  Number(cashCard?.balance_uzs ?? 0) >= 0 ? "text-slate-900" : "text-[#B91C1C]"
                }`}
              >
                {formatMoney(cashCard?.balance_uzs)}
              </div>
            </div>
            <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] space-y-0.5 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Kirim:</span>
                <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(cashCard?.revenue_uzs)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Chiqim:</span>
                <span className="font-semibold text-[#B91C1C] tabular-nums">{formatMoney(cashCard?.expense_uzs)}</span>
              </div>
            </div>
          </button>

          {/* 3. Bank shoti */}
          <button
            type="button"
            onClick={() => navigate("/daily-expenses")}
            className="surface-card text-left p-3 hover:border-[#107C41] transition-colors flex flex-col justify-between"
          >
            <div>
              <div className="text-[12px] font-semibold text-slate-600">Shot qoldig&apos;i — Bank (so&apos;m)</div>
              <div
                className={`text-[20px] font-bold tabular-nums mt-1 ${
                  Number(bankCard?.balance_uzs ?? 0) >= 0 ? "text-slate-900" : "text-[#B91C1C]"
                }`}
              >
                {formatMoney(bankCard?.balance_uzs)}
              </div>
            </div>
            <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] space-y-0.5 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Kirim:</span>
                <span className="font-semibold text-[#15803D] tabular-nums">{formatMoney(bankCard?.revenue_uzs)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Chiqim:</span>
                <span className="font-semibold text-[#B91C1C] tabular-nums">{formatMoney(bankCard?.expense_uzs)}</span>
              </div>
            </div>
          </button>

          {/* 4. Jami Qarz & Bugungi xarajat */}
          <button
            type="button"
            onClick={() => navigate("/daily-expenses")}
            className="surface-card text-left p-3 hover:border-[#107C41] transition-colors flex flex-col justify-between"
          >
            <div>
              <div className="text-[12px] font-semibold text-slate-600">Umumiy qarz (so&apos;m)</div>
              <div className={`text-[20px] font-bold tabular-nums mt-1 ${totalDebtRow > 0 ? "text-[#B91C1C]" : "text-slate-900"}`}>
                {formatMoney(totals?.total_debt_uzs)}
              </div>
            </div>
            <div className="mt-2.5 pt-2 border-t border-[#E2E8F0] space-y-0.5 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Mat / Ish / Uy:</span>
                <span className="font-semibold text-slate-800 tabular-nums text-right">
                  {formatMoney(totals?.materials_debt_uzs)} / {formatMoney(totals?.payroll_debt_uzs)} / {formatMoney(totals?.houses_debt_uzs)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Bugungi xarajat:</span>
                <span className="font-semibold text-[#B91C1C] tabular-nums">{formatMoney(data?.today_expense_uzs)}</span>
              </div>
            </div>
          </button>
        </section>
      )}

      {/* Middle Row: Section Summary (7 cols) + Live Feed (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        <section className="xl:col-span-7 surface-card flex flex-col">
          <h2 className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] font-bold text-[13px] text-slate-900">
            Bo&apos;limlar bo&apos;yicha jamlanma (UZS)
          </h2>
          <div className="overflow-x-auto flex-1">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Bo&apos;lim</th>
                  <th className="text-right">Xarid / Hisob</th>
                  <th className="text-right">Berilgan</th>
                  <th className="text-right">Qarz</th>
                  <th className="text-right">O&apos;tish</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="font-semibold">
                    Qurilish mahsulotlari ({totals?.materials_count ?? 0} ta tur)
                  </td>
                  <td className="num-cell">{formatMoney(totals?.materials_total_cost_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">
                    {formatMoney(totals?.materials_paid_uzs)}
                  </td>
                  <td className="num-cell text-[#B91C1C] font-semibold">
                    {formatMoney(totals?.materials_debt_uzs)}
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => navigate("/materials")}
                      className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[12px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                    >
                      <span>Barchasi</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Ishchilar haqi</td>
                  <td className="num-cell">{formatMoney(totals?.payroll_accrued_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">
                    {formatMoney(totals?.payroll_paid_uzs)}
                  </td>
                  <td className="num-cell text-[#B91C1C] font-semibold">
                    {formatMoney(totals?.payroll_debt_uzs)}
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => navigate("/payroll")}
                      className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[12px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                    >
                      <span>Ochish</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">
                    Sotib olingan uylar ({totals?.houses_count ?? 0} ta)
                  </td>
                  <td className="num-cell">{formatMoney(totals?.houses_agreed_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">
                    {formatMoney(totals?.houses_paid_uzs)}
                  </td>
                  <td className="num-cell text-[#B91C1C] font-semibold">
                    {formatMoney(totals?.houses_debt_uzs)}
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => navigate("/housing")}
                      className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[12px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                    >
                      <span>Ochish</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Kvartira puli (ijara)</td>
                  <td className="num-cell">{formatMoney(totals?.apartment_allowance_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">
                    {formatMoney(totals?.apartment_allowance_uzs)}
                  </td>
                  <td className="num-cell text-slate-600">0</td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => navigate("/housing?tab=allowance")}
                      className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[12px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                    >
                      <span>Ochish</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                <tr>
                  <td className="font-semibold">Qo&apos;shimcha xarajatlar</td>
                  <td className="num-cell">{formatMoney(totals?.extra_expense_uzs)}</td>
                  <td className="num-cell text-[#15803D] font-semibold">
                    {formatMoney(totals?.extra_expense_uzs)}
                  </td>
                  <td className="num-cell text-slate-600">0</td>
                  <td className="text-right">
                    <button
                      type="button"
                      onClick={() => navigate("/daily-expenses")}
                      className="inline-flex items-center gap-1 min-h-[28px] px-2 py-1 text-[12px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                    >
                      <span>Ochish</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td>JAMI:</td>
                  <td className="num-cell">{formatMoney(totalCostRow)}</td>
                  <td className="num-cell text-[#15803D]">{formatMoney(totalPaidRow)}</td>
                  <td className="num-cell text-[#B91C1C]">{formatMoney(totalDebtRow)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section className="xl:col-span-5 surface-card flex flex-col">
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between">
            <h2 className="font-bold text-[13px] text-slate-900">Real-Time Jonli Lenta</h2>
            <span className="text-[11px] text-[#15803D] font-semibold">Oxirgi 15 amal</span>
          </div>
          <div className="divide-y divide-[#E2E8F0] max-h-[248px] overflow-y-auto">
            {(data?.recent_feed ?? []).map((item) => {
              const badge =
                item.action === "CANCEL"
                  ? "bg-red-50 text-[#B91C1C] border-[#B91C1C]/40"
                  : item.action === "TRANSFER"
                  ? "bg-blue-50 text-blue-800 border-blue-400"
                  : "bg-emerald-50 text-[#15803D] border-[#15803D]/40";
              return (
                <div key={item.id} className="px-3.5 py-2 text-[12px]">
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className={`px-1.5 py-0.2 rounded border text-[10px] font-semibold ${badge}`}>
                      {item.action === "CANCEL"
                        ? "BEKOR"
                        : item.action === "TRANSFER"
                        ? "KO'CHIRISH"
                        : "KIRITILDI"}
                    </span>
                    <span className="text-[11px] text-slate-600 tabular-nums">
                      {new Date(item.timestamp).toLocaleString("uz-UZ")}
                    </span>
                  </div>
                  <div className="text-slate-800 leading-snug">{item.summary}</div>
                  <div className="text-[11px] text-slate-600 mt-0.5">{item.user_name}</div>
                </div>
              );
            })}
            {(data?.recent_feed?.length ?? 0) === 0 && (
              <div className="p-4 text-center text-slate-600 text-[12px]">Hozircha harakatlar yo&apos;q</div>
            )}
          </div>
        </section>
      </div>

      {/* Full-Width Project Comparison Table (0 horizontal clipping on desktop) */}
      <section className="surface-card">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
          <h2 className="font-bold text-[13px] text-slate-900">Loyihalar solishtirma jadvali (UZS)</h2>
          <span className="text-[11px] text-slate-600">Filtrlash uchun loyiha nomini bosing</span>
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
                    <td className="font-mono text-[12px] text-slate-600">{p.code}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setSelectedProjectId(selectedProjectId === p.id ? null : p.id)}
                        className="inline-flex items-center min-h-[28px] py-0.5 font-semibold text-slate-900 hover:text-[#107C41] hover:underline text-left"
                      >
                        {p.name}
                      </button>
                    </td>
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
                  <td colSpan={7} className="text-center text-slate-600 py-4">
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
    </div>
  );
}
