import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Eye, FileText } from "lucide-react";
import { apiClient, downloadReport } from "../api/client";
import { DatePeriodPicker } from "../components/DatePeriodPicker";
import { NumericInput } from "../components/NumericInput";
import { useUIStore } from "../store/useUIStore";
import { buildPeriod, periodFileSuffix, type PeriodValue } from "../utils/dateRange";
import { formatMoney } from "../utils/format";
import type { AccountingReportResponse, Brigade, MaterialCategory, Paginated, Supplier } from "../types";

export function ReportsPage() {
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const [period, setPeriod] = useState<PeriodValue>(() => buildPeriod("month"));
  const [dailyPeriod, setDailyPeriod] = useState<PeriodValue>(() => buildPeriod("day"));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [categoryCode, setCategoryCode] = useState("BETON");
  const dateFrom = period.dateFrom;
  const dateTo = period.dateTo;
  const periodSuffix = periodFileSuffix(period);
  const dailySuffix = periodFileSuffix(dailyPeriod);
  const [supplierId, setSupplierId] = useState("");
  const [brigadeId, setBrigadeId] = useState("");
  const [kassaMethod, setKassaMethod] = useState("");
  const [previewReport, setPreviewReport] = useState<"osv" | "akt_sverki" | "kassa_kitobi" | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const resolvedYear = Number(year) || new Date().getFullYear();
  const prevProjectRef = useRef(selectedProjectId);

  useEffect(() => {
    if (prevProjectRef.current === selectedProjectId) return;
    prevProjectRef.current = selectedProjectId;
    setBrigadeId("");
  }, [selectedProjectId]);

  useEffect(() => {
    if (previewReport) {
      previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [previewReport]);

  const { data: categories } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
  });
  const { data: suppliersData } = useQuery<Paginated<Supplier>>({
    queryKey: ["suppliers"],
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/", { params: { page_size: 500 } })).data,
  });
  const { data: brigades = [] } = useQuery<Brigade[]>({
    queryKey: ["brigades", selectedProjectId],
    queryFn: async () =>
      (await apiClient.get("/finance/brigades/", { params: { project: selectedProjectId || undefined } })).data,
  });

  const accParams = {
    report: previewReport ?? "osv",
    project: selectedProjectId || undefined,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
    supplier: previewReport === "akt_sverki" && supplierId ? supplierId : undefined,
    brigade: previewReport === "akt_sverki" && brigadeId ? brigadeId : undefined,
    payment_method: previewReport === "kassa_kitobi" && kassaMethod ? kassaMethod : undefined,
  };

  const { data: accData, isLoading: accLoading, isError: accError, refetch: refetchAcc } = useQuery<AccountingReportResponse>({
    queryKey: ["accounting-report", accParams],
    queryFn: async () => (await apiClient.get("/reports/accounting/", { params: accParams })).data,
    enabled: Boolean(previewReport),
  });

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900">Hisobotlar (1C Buxgalteriya, Excel va PDF)</h1>
          <p className="text-[12px] text-slate-600">
            Yuqoridagi loyiha filtri bo&apos;yicha rasmiy hisobotlar, OSV, Akt sverki va Kassa kitobi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <DatePeriodPicker value={period} onChange={setPeriod} />
        </div>
      </div>

      <div className="surface-card overflow-x-auto">
        <table className="excel-table">
          <thead>
            <tr>
              <th>Hisobot nomi</th>
              <th>Parametrlar</th>
              <th className="text-right">Ko&apos;rish / Yuklab olish</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="font-semibold">1. Asosiy Panel umumiy jamlanmasi</td>
              <td className="text-slate-600 text-[12px]">Joriy loyiha filtri bo&apos;yicha to&apos;liq holat</td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "excel",
                      { report: "dashboard", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined },
                      `asosiy_panel_${periodSuffix}.xlsx`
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
                      { report: "dashboard", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined },
                      `asosiy_panel_${periodSuffix}.pdf`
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
                      { report: "material", category: categoryCode, project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined },
                      `material_${categoryCode}_${periodSuffix}.xlsx`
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
                      { report: "material", category: categoryCode, project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined },
                      `material_${categoryCode}_${periodSuffix}.pdf`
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
              <td className="font-semibold">3. Kunlik / Davriy xarajatlar jamlanmasi</td>
              <td>
                <DatePeriodPicker
                  value={dailyPeriod}
                  onChange={setDailyPeriod}
                  allowAll={false}
                  onExportExcel={() =>
                    downloadReport(
                      "excel",
                      { report: "daily", date_from: dailyPeriod.dateFrom || undefined, date_to: dailyPeriod.dateTo || undefined, project: selectedProjectId },
                      `xarajatlar_${dailySuffix}.xlsx`
                    )
                  }
                  onExportPdf={() =>
                    downloadReport(
                      "pdf",
                      { report: "daily", date_from: dailyPeriod.dateFrom || undefined, date_to: dailyPeriod.dateTo || undefined, project: selectedProjectId },
                      `xarajatlar_${dailySuffix}.pdf`
                    )
                  }
                />
              </td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "excel",
                      { report: "daily", date_from: dailyPeriod.dateFrom || undefined, date_to: dailyPeriod.dateTo || undefined, project: selectedProjectId },
                      `xarajatlar_${dailySuffix}.xlsx`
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
                      { report: "daily", date_from: dailyPeriod.dateFrom || undefined, date_to: dailyPeriod.dateTo || undefined, project: selectedProjectId },
                      `xarajatlar_${dailySuffix}.pdf`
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
              <td className="font-semibold">4. Oylik va Yillik (Naqd / Shot) hisoboti</td>
              <td>
                <NumericInput
                  id="report-year"
                  name="report_year"
                  aria-label="Yillik hisobot yili"
                  mode="integer"
                  min={2020}
                  max={2100}
                  value={year}
                  onValueChange={setYear}
                  className="excel-input w-24 text-[12px] text-center tabular-nums"
                />
              </td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "excel",
                      { report: "monthly", year: resolvedYear, project: selectedProjectId },
                      `oylik_${resolvedYear}.xlsx`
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
                      { report: "monthly", year: resolvedYear, project: selectedProjectId },
                      `oylik_${resolvedYear}.pdf`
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
              <td className="font-semibold">5. Sotib olingan uylar (kelishuv va qarzlar)</td>
              <td className="text-[12px] text-slate-600">Barcha sotib olingan uylar</td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadReport("excel", { report: "houses", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined }, `sotib_olingan_uylar_${periodSuffix}.xlsx`)
                  }
                  className="excel-btn-primary"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadReport("pdf", { report: "houses", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined }, `sotib_olingan_uylar_${periodSuffix}.pdf`)
                  }
                  className="excel-btn-secondary"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </td>
            </tr>

            <tr>
              <td className="font-semibold">6. Odamlarga berilgan kvartira puli</td>
              <td className="text-[12px] text-slate-600">Ijara va kompensatsiya to&apos;lovlari</td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadReport("excel", { report: "allowances", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined }, `kvartira_puli_${periodSuffix}.xlsx`)
                  }
                  className="excel-btn-primary"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadReport("pdf", { report: "allowances", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined }, `kvartira_puli_${periodSuffix}.pdf`)
                  }
                  className="excel-btn-secondary"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </td>
            </tr>

            <tr>
              <td className="font-semibold">7. Qoldiq-aylanma vedomost (1C OSV)</td>
              <td className="text-[12px] text-slate-600">Boshlang&apos;ich qoldiq + Kirim - Chiqim = Oxirgi qoldiq</td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewReport("osv")}
                  className="excel-btn-secondary"
                >
                  <Eye className="w-3.5 h-3.5 text-[#107C41]" />
                  <span>Ko&apos;rish</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "excel",
                      { report: "osv", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined },
                      "osv_vedomost.xlsx"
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
                      { report: "osv", project: selectedProjectId, date_from: dateFrom || undefined, date_to: dateTo || undefined },
                      "osv_vedomost.pdf"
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
              <td className="font-semibold">8. Solishtirma dalolatnoma (Akt sverki)</td>
              <td className="space-x-1.5">
                <select
                  id="report-akt-supplier"
                  name="report_akt_supplier"
                  aria-label="Yetkazib beruvchi bo'yicha akt sverki"
                  value={supplierId}
                  onChange={(e) => {
                    setSupplierId(e.target.value);
                    if (e.target.value) setBrigadeId("");
                  }}
                  className="excel-input text-[12px]"
                >
                  <option value="">Barcha yetkazib beruvchilar</option>
                  {(suppliersData?.results ?? []).map((s) => (
                    <option key={s.id} value={String(s.id)}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  id="report-akt-brigade"
                  name="report_akt_brigade"
                  aria-label="Brigada bo'yicha akt sverki"
                  value={brigadeId}
                  onChange={(e) => {
                    setBrigadeId(e.target.value);
                    if (e.target.value) setSupplierId("");
                  }}
                  className="excel-input text-[12px]"
                >
                  <option value="">Yoki brigada tanlang...</option>
                  {brigades.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewReport("akt_sverki")}
                  className="excel-btn-secondary"
                >
                  <Eye className="w-3.5 h-3.5 text-[#107C41]" />
                  <span>Ko&apos;rish</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "excel",
                      {
                        report: "akt_sverki",
                        project: selectedProjectId,
                        date_from: dateFrom || undefined,
                        date_to: dateTo || undefined,
                        supplier: supplierId || undefined,
                        brigade: brigadeId || undefined,
                      },
                      "akt_sverki.xlsx"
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
                      {
                        report: "akt_sverki",
                        project: selectedProjectId,
                        date_from: dateFrom || undefined,
                        date_to: dateTo || undefined,
                        supplier: supplierId || undefined,
                        brigade: brigadeId || undefined,
                      },
                      "akt_sverki.pdf"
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
              <td className="font-semibold">9. Kassa kitobi (PKO / RKO registri)</td>
              <td>
                <select
                  id="report-kassa-method"
                  name="report_kassa_method"
                  aria-label="Kassa usuli"
                  value={kassaMethod}
                  onChange={(e) => setKassaMethod(e.target.value)}
                  className="excel-input text-[12px]"
                >
                  <option value="">Naqd + Shot (Barchasi)</option>
                  <option value="CASH">Faqat Naqd kassa</option>
                  <option value="BANK_TRANSFER">Faqat Shot / Bank</option>
                </select>
              </td>
              <td className="text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewReport("kassa_kitobi")}
                  className="excel-btn-secondary"
                >
                  <Eye className="w-3.5 h-3.5 text-[#107C41]" />
                  <span>Ko&apos;rish</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadReport(
                      "excel",
                      {
                        report: "kassa_kitobi",
                        project: selectedProjectId,
                        date_from: dateFrom || undefined,
                        date_to: dateTo || undefined,
                        payment_method: kassaMethod || undefined,
                      },
                      "kassa_kitobi.xlsx"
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
                      {
                        report: "kassa_kitobi",
                        project: selectedProjectId,
                        date_from: dateFrom || undefined,
                        date_to: dateTo || undefined,
                        payment_method: kassaMethod || undefined,
                      },
                      "kassa_kitobi.pdf"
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

      {previewReport && (
        <div ref={previewRef} className="surface-card overflow-hidden">
          <div className="px-3.5 py-2 bg-[#F8FAFC] border-b border-[#CBD5E1] flex items-center justify-between gap-2">
            <h2 className="font-bold text-[13.5px] text-slate-900">
              {accLoading ? "Hisobot yuklanmoqda..." : accData?.title ?? "Hisobot ko'rish"}
            </h2>
            <button
              type="button"
              onClick={() => setPreviewReport(null)}
              className="excel-btn-secondary text-[11.5px] py-1"
            >
              Yopish
            </button>
          </div>
          {accError && (
            <div role="alert" className="m-3 rounded-[5px] border border-red-300 bg-red-50 text-red-800 px-3 py-2 text-[12.5px] flex items-center justify-between gap-2">
              <span>Hisobotni yuklashda xatolik yuz berdi.</span>
              <button type="button" onClick={() => refetchAcc()} className="excel-btn-secondary text-[11.5px]">
                Qayta yuklash
              </button>
            </div>
          )}
          {!accLoading && !accError && accData && (
            <div className="overflow-x-auto">
              <table className="excel-table">
                <thead>
                  <tr>
                    {accData.headers.map((h, i) => (
                      <th key={`${h}-${i}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {accData.rows.length === 0 ? (
                    <tr>
                      <td colSpan={accData.headers.length} className="text-center py-6 text-slate-500">
                        Tanlangan davr uchun ma&apos;lumot topilmadi
                      </td>
                    </tr>
                  ) : (
                    accData.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className={
                              accData.money_cols.includes(ci)
                                ? "num-cell font-semibold"
                                : ci === 0
                                ? "excel-row-num"
                                : ""
                            }
                          >
                            {accData.money_cols.includes(ci) ? formatMoney(cell) : String(cell)}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
                {accData.rows.length > 0 && (
                  <tfoot>
                    <tr>
                      {accData.total_row.map((cell, ci) => (
                        <td
                          key={ci}
                          className={accData.money_cols.includes(ci) ? "num-cell font-bold" : "font-bold"}
                        >
                          {accData.money_cols.includes(ci) ? formatMoney(cell) : String(cell)}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
