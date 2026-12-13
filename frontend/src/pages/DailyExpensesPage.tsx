import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Download, FileText, Plus, Search } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { SortableTh, sortRowsClient } from "../components/SortableTh";
import { useInsertHotkey } from "../components/ListShell";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, paymentMethodLabel, shiftDateISO, todayISO } from "../utils/format";
import type { DailyExpensesResponse } from "../types";

function docRouteForDailyExpense(item: DailyExpensesResponse["items"][number]): string | null {
  const docParam = item.doc_group ? `doc_group=${item.doc_group}` : `doc=${item.raw_id}`;
  switch (item.source_type) {
    case "SUPPLIER_PAYMENT":
      return `/operator-desk?tab=payment&${docParam}`;
    case "WORKER_PAYROLL":
      return `/operator-desk?tab=payroll&${docParam}`;
    case "PROJECT_EXPENSE":
      return `/operator-desk?tab=payroll&payroll_mode=extra&${docParam}`;
    case "HOUSE_PURCHASE_PAYMENT":
      return `/operator-desk?tab=housing&sub=house_payment&${docParam}`;
    case "APARTMENT_ALLOWANCE":
      return `/operator-desk?tab=housing&sub=allowance&${docParam}`;
    default:
      return null;
  }
}

export function DailyExpensesPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const [selectedDate, setSelectedDate] = useState(todayISO());
  const [search, setSearch] = useState("");
  const [ordering, setOrdering] = useState("");

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const today = todayISO();
  useInsertHotkey(() => navigate("/operator-desk?tab=payroll&payroll_mode=extra&mode=form"), canWrite);

  const { data, isLoading } = useQuery<DailyExpensesResponse>({
    queryKey: ["daily-expenses", selectedDate, selectedProjectId],
    queryFn: async () =>
      (
        await apiClient.get("/finance/daily-expenses/", {
          params: { date: selectedDate, project: selectedProjectId || undefined },
        })
      ).data,
  });

  const items = useMemo(() => {
    const raw = data?.items ?? [];
    const q = search.trim().toLowerCase();
    const filtered = q
      ? raw.filter(
          (i) =>
            i.project_name.toLowerCase().includes(q) ||
            i.source_label.toLowerCase().includes(q) ||
            i.title.toLowerCase().includes(q) ||
            i.notes.toLowerCase().includes(q) ||
            i.created_by_name.toLowerCase().includes(q)
        )
      : raw;
    return sortRowsClient(filtered, ordering, {
      project_name: (r) => r.project_name,
      source_label: (r) => r.source_label,
      title: (r) => r.title,
      amount_uzs: (r) => Number(r.amount_uzs),
    });
  }, [data?.items, search, ordering]);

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

          {canWrite && (
            <button
              type="button"
              onClick={() => navigate("/operator-desk?tab=payroll&payroll_mode=extra&mode=form")}
              className="excel-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Yangi hujjat</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              downloadReport(
                "excel",
                { report: "daily", date: selectedDate, project: selectedProjectId },
                `kunlik_xarajat_${selectedDate}.xlsx`
              )
            }
            className="excel-btn-secondary"
          >
            <Download className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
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
        <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12.5px] font-semibold text-slate-800">
            Kunlik operatsiyalar ({items.length})
          </span>
          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              id="daily-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Kunlik xarajatlardan qidirish"
              placeholder="Loyiha, bo'lim, tavsif, xodim..."
              className="excel-input text-[12px] pl-8 py-1 bg-white w-full"
            />
          </div>
        </div>
        <table className="excel-table">
          <thead>
            <tr>
              <th>№</th>
              <SortableTh label="Loyiha" field="project_name" ordering={ordering} onSort={setOrdering} />
              <SortableTh label="Bo'lim" field="source_label" ordering={ordering} onSort={setOrdering} />
              <SortableTh label="Tavsif / Kimga" field="title" ordering={ordering} onSort={setOrdering} />
              <th>To&apos;lov turi</th>
              <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={setOrdering} align="right" />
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
                      onClick={() => navigate("/operator-desk?tab=payroll&payroll_mode=extra&mode=form")}
                      className="excel-btn-primary mt-2"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Xarajat kiritish</span>
                    </button>
                  )}
                </td>
              </tr>
            )}
            {items.map((item, idx) => {
              const target = docRouteForDailyExpense(item);
              return (
              <tr
                key={item.id}
                onDoubleClick={() => {
                  if (target) navigate(target);
                }}
                className={target ? "cursor-pointer" : ""}
                title={target ? "Hujjatni ochish uchun ikki marta bosing" : undefined}
              >
                <td className="tabular-nums text-slate-600">{idx + 1}</td>
                <td>{item.project_name}</td>
                <td className="font-medium">
                  {item.doc_number && (
                    <span className="mr-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10.5px]">
                      {item.doc_number}
                    </span>
                  )}
                  {item.source_label}
                </td>
                <td>{item.title}</td>
                <td>{paymentMethodLabel(item.payment_method)}</td>
                <td className="num-cell font-semibold text-[#B91C1C]">{formatMoney(item.amount_uzs)}</td>
                <td className="text-[12px] text-slate-600">{item.notes}</td>
                <td className="text-[12px] text-slate-700">{item.created_by_name}</td>
              </tr>
              );
            })}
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
