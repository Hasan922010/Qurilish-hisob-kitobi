import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, FileText } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { formatMoney } from "../utils/format";
import type { MonthlyChartsResponse } from "../types";

function formatAxisMoney(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}Mlrd`;
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
  return String(v);
}

export function MonthlyChartsPage() {
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const yearOptions = Array.from(
    new Set([year, ...Array.from({ length: 7 }, (_, i) => currentYear - 4 + i)])
  ).sort((a, b) => a - b);

  const { data, isLoading, isError, refetch } = useQuery<MonthlyChartsResponse>({
    queryKey: ["monthly-charts", year, selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get("/finance/monthly-charts/", {
          params: { year, project: selectedProjectId || undefined },
        })
      ).data,
  });

  const chartData = (data?.months ?? []).map((m) => ({
    oy: m.month_name === "Iyun" || m.month_name === "Iyul" ? m.month_name : m.month_name.slice(0, 3),
    Tushum: Number(m.total_revenue_uzs),
    "Naqd xarajat": Number(m.cash_expense_uzs),
    "Shotdan xarajat": Number(m.bank_expense_uzs),
  }));

  return (
    <div className="space-y-4">
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[16px] font-bold text-gray-900">
          Oylik grafik — Kirim (Tushum) va Xarajatlar (Naqd / Shot)
        </h1>
        <div className="flex items-center gap-2">
          <select
            id="monthly-year-select"
            name="year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            aria-label="Yil tanlash"
            className="excel-input text-[12px]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}-yil
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() =>
              downloadReport("excel", { report: "monthly", year, project: selectedProjectId }, `oylik_${year}.xlsx`)
            }
            className="excel-btn-primary"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadReport("pdf", { report: "monthly", year, project: selectedProjectId }, `oylik_${year}.pdf`)
            }
            className="excel-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {isError && (
        <div role="alert" className="surface-card border-red-300 bg-red-50 text-red-800 px-3.5 py-2.5 text-[13px] flex items-center justify-between gap-2">
          <span>Oylik grafik ma&apos;lumotlarini yuklashda xatolik yuz berdi.</span>
          <button type="button" onClick={() => refetch()} className="excel-btn-secondary text-[12px]">
            Qayta yuklash
          </button>
        </div>
      )}

      {/* Chart */}
      <div className="surface-card p-3">
        <div className="text-[13px] font-semibold text-gray-800 mb-2">
          {year}-yil oylar kesimidagi Tushum vs Xarajat (so&apos;m)
        </div>
        {isLoading ? (
          <div role="status" className="h-72 flex items-center justify-center text-gray-500">Yuklanmoqda...</div>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="oy" tick={{ fontSize: 11 }} interval={0} />
                <YAxis
                  width={68}
                  tick={{ fontSize: 11 }}
                  tickFormatter={formatAxisMoney}
                />
                <Tooltip formatter={(val: number) => `${formatMoney(val)} so'm`} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Tushum" fill="#107C41" />
                <Bar dataKey="Naqd xarajat" fill="#B91C1C" />
                <Bar dataKey="Shotdan xarajat" fill="#2563EB" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Excel Monthly Summary Table */}
      <div className="surface-card overflow-x-auto">
        <table className="excel-table">
          <thead>
            <tr>
              <th>Oy</th>
              <th className="text-right">Naqd xarajat (UZS)</th>
              <th className="text-right">Shotdan xarajat (UZS)</th>
              <th className="text-right">Jami xarajat (UZS)</th>
              <th className="text-right">Naqd tushum (UZS)</th>
              <th className="text-right">Shotdan tushum (UZS)</th>
              <th className="text-right">Jami tushum (UZS)</th>
              <th className="text-right">Sof qoldiq (UZS)</th>
            </tr>
          </thead>
          <tbody>
            {(data?.months ?? []).map((m) => {
              const net = Number(m.net_uzs);
              return (
                <tr key={m.month}>
                  <td className="font-medium">{m.month_name}</td>
                  <td className="num-cell">{formatMoney(m.cash_expense_uzs)}</td>
                  <td className="num-cell">{formatMoney(m.bank_expense_uzs)}</td>
                  <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(m.total_expense_uzs)}</td>
                  <td className="num-cell">{formatMoney(m.cash_revenue_uzs)}</td>
                  <td className="num-cell">{formatMoney(m.bank_revenue_uzs)}</td>
                  <td className="num-cell font-semibold text-[#15803D]">{formatMoney(m.total_revenue_uzs)}</td>
                  <td className={`num-cell font-bold ${net >= 0 ? "text-[#15803D]" : "text-[#B91C1C]"}`}>
                    {formatMoney(m.net_uzs)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          {data && (
            <tfoot>
              <tr>
                <td>YILLIK JAMI:</td>
                <td className="num-cell">{formatMoney(data.totals.cash_expense_uzs)}</td>
                <td className="num-cell">{formatMoney(data.totals.bank_expense_uzs)}</td>
                <td className="num-cell text-[#B91C1C]">{formatMoney(data.totals.total_expense_uzs)}</td>
                <td className="num-cell">{formatMoney(data.totals.cash_revenue_uzs)}</td>
                <td className="num-cell">{formatMoney(data.totals.bank_revenue_uzs)}</td>
                <td className="num-cell text-[#15803D]">{formatMoney(data.totals.total_revenue_uzs)}</td>
                <td
                  className={`num-cell font-bold ${
                    Number(data.totals.net_uzs) >= 0 ? "text-[#15803D]" : "text-[#B91C1C]"
                  }`}
                >
                  {formatMoney(data.totals.net_uzs)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
