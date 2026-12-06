import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { todayISO } from "../utils/format";
import type { MaterialCategory } from "../types";

export function ReportsPage() {
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const [date, setDate] = useState(todayISO());
  const [year, setYear] = useState(new Date().getFullYear());
  const [categoryCode, setCategoryCode] = useState("BETON");

  const { data: categories } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
  });

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2">
        <h1 className="text-[16px] font-bold text-gray-900">Hisobotlar (Excel .xlsx va PDF eksport)</h1>
        <p className="text-[11px] text-gray-600">
          Tanlangan loyiha filtri bo&apos;yicha rasmiy hisobotlarni yuklab oling.
        </p>
      </div>

      <table className="excel-table">
        <thead>
          <tr>
            <th>Hisobot nomi</th>
            <th>Parametrlar</th>
            <th className="text-right">Yuklab olish</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="font-semibold">1. Asosiy Panel 16 ta karta jamlanmasi</td>
            <td className="text-gray-600 text-[12px]">Joriy loyiha filtri bo&apos;yicha to&apos;liq holat</td>
            <td className="text-right whitespace-nowrap space-x-1.5">
              <button
                type="button"
                onClick={() =>
                  downloadReport("excel", { report: "dashboard", project: selectedProjectId }, "asosiy_panel.xlsx")
                }
                className="excel-btn-primary"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Excel</span>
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
            </td>
          </tr>

          <tr>
            <td className="font-semibold">2. Material kategoriyasi bo&apos;yicha kirimlar</td>
            <td>
              <select
                id="report-material-category"
                name="category_code"
                aria-label="Material kategoriyasini tanlash"
                value={categoryCode}
                onChange={(e) => setCategoryCode(e.target.value)}
                className="excel-input text-[12px]"
              >
                {(categories ?? []).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </td>
            <td className="text-right whitespace-nowrap space-x-1.5">
              <button
                type="button"
                onClick={() =>
                  downloadReport(
                    "excel",
                    { report: "material", category: categoryCode, project: selectedProjectId },
                    `material_${categoryCode}.xlsx`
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
                    { report: "material", category: categoryCode, project: selectedProjectId },
                    `material_${categoryCode}.pdf`
                  )
                }
                className="excel-btn-secondary"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </td>
          </tr>

          <tr>
            <td className="font-semibold">3. Kunlik xarajatlar hisoboti</td>
            <td>
              <input
                id="report-daily-date"
                name="report_date"
                aria-label="Kunlik xarajat sanasi"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="excel-input text-[12px]"
              />
            </td>
            <td className="text-right whitespace-nowrap space-x-1.5">
              <button
                type="button"
                onClick={() =>
                  downloadReport(
                    "excel",
                    { report: "daily", date, project: selectedProjectId },
                    `kunlik_${date}.xlsx`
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
                    { report: "daily", date, project: selectedProjectId },
                    `kunlik_${date}.pdf`
                  )
                }
                className="excel-btn-secondary"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </td>
          </tr>

          <tr>
            <td className="font-semibold">4. Oylik moliyaviy jamlanma (12 oy)</td>
            <td>
              <input
                id="report-monthly-year"
                name="report_year"
                aria-label="Oylik hisobot yili"
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="excel-input w-24 text-[12px]"
              />
            </td>
            <td className="text-right whitespace-nowrap space-x-1.5">
              <button
                type="button"
                onClick={() =>
                  downloadReport(
                    "excel",
                    { report: "monthly", year, project: selectedProjectId },
                    `oylik_${year}.xlsx`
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
                    { report: "monthly", year, project: selectedProjectId },
                    `oylik_${year}.pdf`
                  )
                }
                className="excel-btn-secondary"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
