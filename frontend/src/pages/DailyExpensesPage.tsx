import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, FileText, Plus } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, paymentMethodLabel, shiftDateISO, todayISO } from "../utils/format";
import type { DailyExpensesResponse } from "../types";

export function DailyExpensesPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const [selectedDate, setSelectedDate] = useState(todayISO());

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const today = todayISO();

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
      {/* Header + Quick Date Stepper */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900">Kunlik xarajatlar</h1>
          <p className="text-[11.5px] text-slate-600">
            Tanlangan sanadagi barcha material to&apos;lovlari, ishchilar haqi va qo&apos;shimcha xarajatlar
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedDate(shiftDateISO(selectedDate, -1))}
            className="excel-btn-secondary px-2"
            aria-label="Kecha (oldingi kun)"
            title="Oldingi kun"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Kecha</span>
          </button>
          <input
            id="daily-expense-date"
            name="date"
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            aria-label="Sana tanlash"
            className="excel-input text-[12.5px]"
          />
          <button
            type="button"
            onClick={() => setSelectedDate(today)}
            className={selectedDate === today ? "excel-btn-primary px-2.5" : "excel-btn-secondary px-2.5"}
          >
            Bugun
          </button>
          <button
            type="button"
            onClick={() => setSelectedDate(shiftDateISO(selectedDate, 1))}
            className="excel-btn-secondary px-2"
            aria-label="Ertaga (keyingi kun)"
            title="Keyingi kun"
          >
            <span className="hidden sm:inline">Ertaga</span>
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="h-5 w-px bg-[#CBD5E1] mx-0.5 hidden sm:block" />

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
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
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
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* 3 Compact Summary Cells */}
      <div className="surface-card grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0]">
        <div className="p-3">
          <div className="text-[11.5px] font-medium text-slate-600">Naqd xarajat (UZS)</div>
          <div className="text-[17px] font-bold tabular-nums text-slate-900 mt-0.5">
            {formatMoney(data?.totals.cash_uzs)}
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11.5px] font-medium text-slate-600">Shotdan o&apos;tkazilgan (UZS)</div>
          <div className="text-[17px] font-bold tabular-nums text-slate-900 mt-0.5">
            {formatMoney(data?.totals.bank_uzs)}
          </div>
        </div>
        <div className="p-3">
          <div className="text-[11.5px] font-medium text-slate-600">Kunlik jami (UZS)</div>
          <div className="text-[17px] font-bold tabular-nums text-[#B91C1C] mt-0.5">
            {formatMoney(data?.totals.total_uzs)}
          </div>
        </div>
      </div>

      {/* Excel Table */}
      <div className="surface-card overflow-x-auto">
        <table className="excel-table">
          <thead>
            <tr>
              <th>№</th>
              <th>Loyiha</th>
              <th>Bo&apos;lim</th>
              <th>Tavsif / Kimga</th>
              <th>To&apos;lov turi</th>
              <th className="text-right">Summa (UZS)</th>
              <th>Izoh</th>
              <th>Xodim</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={8} className="text-center py-6 text-slate-600">
                  Yuklanmoqda...
                </td>
              </tr>
            )}
            {!isLoading && items.length === 0 && (
              <tr>
                <td colSpan={8} className="text-center py-8 text-slate-600 space-y-2">
                  <div>{selectedDate} sanasi uchun xarajatlar kiritilmagan.</div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => navigate("/operator-desk?tab=payroll")}
                      className="excel-btn-primary mt-2"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Xarajat kiritish</span>
                    </button>
                  )}
                </td>
              </tr>
            )}
            {items.map((item, idx) => (
              <tr key={item.id}>
                <td className="tabular-nums text-slate-600">{idx + 1}</td>
                <td>{item.project_name}</td>
                <td className="font-medium">{item.source_label}</td>
                <td>{item.title}</td>
                <td>{paymentMethodLabel(item.payment_method)}</td>
                <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(item.amount_uzs)}</td>
                <td className="text-[12px] text-slate-600">{item.notes}</td>
                <td className="text-[12px] text-slate-700">{item.created_by_name}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5}>KUNLIK JAMI ({selectedDate}):</td>
              <td className="num-cell text-[#B91C1C]">{formatMoney(data?.totals.total_uzs)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
