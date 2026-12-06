import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, paymentMethodLabel, todayISO } from "../utils/format";
import type { DailyExpensesResponse } from "../types";

export function DailyExpensesPage() {
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const [selectedDate, setSelectedDate] = useState(todayISO());

  const { data, isLoading } = useQuery<DailyExpensesResponse>({
    queryKey: ["daily-expenses", selectedDate, selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get("/finance/daily-expenses/", {
          params: { date: selectedDate, project: selectedProjectId || undefined },
        })
      ).data,
  });

  const items = data?.items ?? [];

  return (
    <div className="space-y-3">
      <div className="border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[16px] font-bold text-gray-900">Kunlik xarajatlar jadvali</h1>
          <p className="text-[11px] text-gray-600">
            Tanlangan sanadagi barcha material to&apos;lovlari, ishchilar haqi va qo&apos;shimcha xarajatlar
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            id="daily-expense-date"
            name="date"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            aria-label="Sana tanlash"
            className="excel-input text-[12px]"
          />
          <button
            type="button"
            onClick={() =>
              downloadReport(
                "excel",
                { report: "daily", date: selectedDate, project: selectedProjectId },
                `kunlik_xarajat_${selectedDate}.xlsx`
              )
            }
            className="excel-btn-primary"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() =>
              downloadReport(
                "pdf",
                { report: "daily", date: selectedDate, project: selectedProjectId },
                `kunlik_xarajat_${selectedDate}.pdf`
              )
            }
            className="excel-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* 3 Compact Summary Cells */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#D1D5DB] divide-y sm:divide-y-0 sm:divide-x divide-[#D1D5DB] bg-white">
        <div className="p-2.5">
          <div className="text-[11px] text-gray-500 uppercase">Naqd xarajat (UZS)</div>
          <div className="text-[15px] font-bold tabular-nums text-gray-900 mt-0.5">
            {formatMoney(data?.totals.cash_uzs)}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-500 uppercase">Shotdan o&apos;tkazilgan (UZS)</div>
          <div className="text-[15px] font-bold tabular-nums text-gray-900 mt-0.5">
            {formatMoney(data?.totals.bank_uzs)}
          </div>
        </div>
        <div className="p-2.5">
          <div className="text-[11px] text-gray-500 uppercase">Kunlik jami (UZS)</div>
          <div className="text-[15px] font-bold tabular-nums text-[#B91C1C] mt-0.5">
            {formatMoney(data?.totals.total_uzs)}
          </div>
        </div>
      </div>

      {/* Excel Table */}
      <div className="border border-[#D1D5DB] overflow-x-auto">
        <table className="excel-table">
          <thead>
            <tr>
              <th>№</th>
              <th>Sana</th>
              <th>Loyiha</th>
              <th>Bo&apos;lim</th>
              <th>Tavsif / Kimga</th>
              <th>To&apos;lov turi</th>
              <th className="text-right">Summa (UZS)</th>
              <th>Izoh</th>
              <th>Kiritgan xodim</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={9} className="text-center py-6 text-gray-500">
                  Yuklanmoqda...
                </td>
              </tr>
            )}
            {!isLoading && items.length === 0 && (
              <tr>
                <td colSpan={9} className="text-center py-6 text-gray-500">
                  {selectedDate} sanasi uchun xarajatlar kiritilmagan
                </td>
              </tr>
            )}
            {items.map((item, idx) => (
              <tr key={item.id}>
                <td className="tabular-nums text-gray-500">{idx + 1}</td>
                <td className="tabular-nums whitespace-nowrap">{item.date}</td>
                <td>{item.project_name}</td>
                <td className="font-medium">{item.source_label}</td>
                <td>{item.title}</td>
                <td>{paymentMethodLabel(item.payment_method)}</td>
                <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(item.amount_uzs)}</td>
                <td className="text-[12px] text-gray-600">{item.notes}</td>
                <td className="text-[12px] text-gray-700">{item.created_by_name}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>KUNLIK JAMI ({selectedDate}):</td>
              <td className="num-cell text-[#B91C1C]">{formatMoney(data?.totals.total_uzs)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
