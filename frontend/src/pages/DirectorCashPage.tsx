import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Ban, Download, FileText, Pencil, Plus, RotateCcw, Search, Wallet } from "lucide-react";
import { apiClient, downloadReport, extractErrorMessage } from "../api/client";
import { CancelModal } from "../components/CancelModal";
import { CatalogSelect } from "../components/CatalogSelect";
import { DatePeriodPicker } from "../components/DatePeriodPicker";
import { FormaModal, useInsertHotkey } from "../components/ListShell";
import { NumericInput } from "../components/NumericInput";
import { PaginationBar } from "../components/PaginationBar";
import { SortableTh } from "../components/SortableTh";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { buildPeriod, periodFileSuffix, type PeriodValue } from "../utils/dateRange";
import { formatMoney, paymentMethodLabel, todayISO } from "../utils/format";
import type {
  ConstructionProject,
  Currency,
  DirectorCashResponse,
  Paginated,
  PaymentMethod,
  SystemSettings,
  User,
} from "../types";

export function DirectorCashPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);

  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const isSuperAdmin = user?.role === "SUPERADMIN";

  const [search, setSearch] = useState("");
  const [directionFilter, setDirectionFilter] = useState<"" | "TAKE" | "RETURN">("");
  const [methodFilter, setMethodFilter] = useState("");
  const [period, setPeriod] = useState<PeriodValue>(() => buildPeriod("all"));
  const dateFrom = period.dateFrom;
  const dateTo = period.dateTo;
  const dcExportParams = { report: "director_cash", project: selectedProjectId, date_from: dateFrom, date_to: dateTo };
  const dcSuffix = periodFileSuffix(period);
  const [showCancelled, setShowCancelled] = useState(false);
  const [ordering, setOrdering] = useState("");
  const [pageState, setPageState] = useState({ project: selectedProjectId, page: 1 });
  const page = pageState.project === selectedProjectId ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ project: selectedProjectId, page: next });

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{ id: number; label: string } | null>(null);
  const [cancelErr, setCancelErr] = useState("");
  const [formErr, setFormErr] = useState("");

  const resetDCForm = () => {
    setEditingId(null);
    setFormErr("");
    setForm({
      project: defaultProj,
      director_name: "",
      direction: "TAKE",
      amount: "",
      currency: "UZS",
      exchange_rate: defaultRate,
      payment_method: "CASH",
      date: todayISO(),
      notes: "",
    });
  };

  useInsertHotkey(
    () => {
      resetDCForm();
      setShowForm(true);
    },
    canWrite && !showForm
  );

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
  });
  const { data: sysSettings } = useQuery<SystemSettings>({
    queryKey: ["system-settings"],
    queryFn: async () => (await apiClient.get("/auth/settings/")).data,
  });
  const { data: usersData } = useQuery<Paginated<User>>({
    queryKey: ["admin-users"],
    queryFn: async () => (await apiClient.get("/auth/users/", { params: { page_size: 200 } })).data,
    enabled: isSuperAdmin,
  });

  const projects = projectsData?.results ?? [];
  const defaultRate = sysSettings?.default_usd_rate
    ? String(Math.round(Number(sysSettings.default_usd_rate)))
    : "12850";
  const defaultProj = selectedProjectId ? String(selectedProjectId) : projects[0] ? String(projects[0].id) : "";

  const [form, setForm] = useState({
    project: defaultProj,
    director_name: "",
    direction: "TAKE" as "TAKE" | "RETURN",
    amount: "",
    currency: "UZS" as Currency,
    exchange_rate: defaultRate,
    payment_method: "CASH" as PaymentMethod,
    date: todayISO(),
    notes: "",
  });

  useEffect(() => {
    if (showForm || editingId !== null) return;
    setForm((prev) => ({
      ...prev,
      project: defaultProj || prev.project,
      exchange_rate: defaultRate,
    }));
  }, [defaultProj, defaultRate, showForm, editingId]);

  const { data, isLoading, isError, refetch } = useQuery<DirectorCashResponse>({
    queryKey: [
      "director-cash",
      selectedProjectId,
      directionFilter,
      methodFilter,
      dateFrom,
      dateTo,
      showCancelled,
      search,
      ordering,
      page,
    ],
    queryFn: async () => {
      const params: Record<string, string | number | boolean> = { page };
      if (selectedProjectId) params.project = selectedProjectId;
      if (directionFilter) params.direction = directionFilter;
      if (methodFilter) params.payment_method = methodFilter;
      if (dateFrom) params.date_from = dateFrom;
      if (dateTo) params.date_to = dateTo;
      if (!showCancelled) params.is_cancelled = false;
      if (search.trim()) params.search = search.trim();
      if (ordering) params.ordering = ordering;
      return (await apiClient.get("/finance/director-cash/", { params })).data;
    },
  });

  const createMut = useMutation({
    mutationFn: async () => {
      const payload = {
        project: Number(form.project),
        director_name: form.director_name.trim(),
        direction: form.direction,
        amount: form.amount,
        currency: form.currency,
        exchange_rate: form.currency === "USD" ? form.exchange_rate : "1.00",
        payment_method: form.payment_method,
        date: form.date,
        notes: form.notes,
      };
      return editingId
        ? apiClient.patch(`/finance/director-cash/${editingId}/`, payload)
        : apiClient.post("/finance/director-cash/", payload);
    },
    onSuccess: () => {
      addToast(
        "success",
        editingId
          ? "Boshliq kassa yozuvi yangilandi!"
          : form.direction === "TAKE"
          ? "Boshliq kassadan pul olgani saqlandi!"
          : "Boshliq kassaga pul qaytargani saqlandi!"
      );
      setFormErr("");
      setEditingId(null);
      setForm((prev) => ({ ...prev, amount: "", notes: "" }));
      setShowForm(false);
      queryClient.invalidateQueries();
    },
    onError: (err) => setFormErr(extractErrorMessage(err)),
  });

  const cancelMut = useMutation({
    mutationFn: async ({ id, reason }: { id: number; reason: string }) =>
      apiClient.post(`/finance/director-cash/${id}/cancel/`, { cancel_reason: reason }),
    onSuccess: () => {
      addToast("warning", "Yozuv bekor qilindi va kassa balansi tiklandi.");
      setCancelTarget(null);
      setCancelErr("");
      queryClient.invalidateQueries();
    },
    onError: (err) => setCancelErr(extractErrorMessage(err)),
  });

  const rows = data?.results ?? [];
  const totals = data?.totals;
  const byDirector = totals?.by_director ?? [];
  const takenTotal = Number(totals?.taken_uzs ?? 0);
  const returnedTotal = Number(totals?.returned_uzs ?? 0);
  const heldTotal = Number(totals?.held_uzs ?? 0);

  const bossNameSuggestions = Array.from(
    new Set([
      ...(usersData?.results ?? [])
        .filter((u) => u.role === "DIRECTOR" || u.role === "SUPERADMIN")
        .map((u) => u.full_name || u.username),
      ...byDirector.map((d) => d.director_name),
    ])
  ).filter(Boolean);

  const pageTaken = rows
    .filter((r) => !r.is_cancelled && r.direction === "TAKE")
    .reduce((a, b) => a + Number(b.amount_uzs), 0);
  const pageReturned = rows
    .filter((r) => !r.is_cancelled && r.direction === "RETURN")
    .reduce((a, b) => a + Number(b.amount_uzs), 0);

  const handleQuickReturn = (directorName: string, heldAmt: number) => {
    setEditingId(null);
    setForm({
      project: defaultProj,
      director_name: directorName,
      direction: "RETURN",
      currency: "UZS",
      exchange_rate: defaultRate,
      payment_method: "CASH",
      amount: heldAmt > 0 ? String(heldAmt) : "",
      date: todayISO(),
      notes: "",
    });
    setFormErr("");
    setShowForm(true);
  };

  const resetFilters = () => {
    setPage(1);
    setSearch("");
    setDirectionFilter("");
    setMethodFilter("");
    setPeriod(buildPeriod("all"));
    setShowCancelled(false);
  };
  const hasFilters = Boolean(search || directionFilter || methodFilter || dateFrom || dateTo || showCancelled);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900">Boshliqlar kassa hisob-kitobi</h1>
          <p className="text-[12px] text-slate-600">
            Boshliqlarning kassadan pul olishi va qaytarishi — kassa balansi real yangilanadi, loyiha xarajatini buzmaydi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => downloadReport("excel", dcExportParams, `boshliqlar_kassa_${dcSuffix}.xlsx`)}
            className="excel-btn-secondary"
          >
            <Download className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => downloadReport("pdf", dcExportParams, `boshliqlar_kassa_${dcSuffix}.pdf`)}
            className="excel-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PDF</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                if (showForm) {
                  setShowForm(false);
                  resetDCForm();
                } else {
                  resetDCForm();
                  setShowForm(true);
                }
              }}
              className="excel-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{showForm ? "Formani yopish" : "Yangi amal"}</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card p-3">
          <div className="text-[12px] font-semibold text-slate-600">Kassadan jami olingan (UZS)</div>
          <div className="text-[20px] font-bold text-[#B91C1C] tabular-nums mt-1">{formatMoney(takenTotal)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{totals?.active_count ?? 0} ta faol yozuv</div>
        </div>
        <div className="surface-card p-3">
          <div className="text-[12px] font-semibold text-slate-600">Kassaga qaytarilgan (UZS)</div>
          <div className="text-[20px] font-bold text-[#15803D] tabular-nums mt-1">{formatMoney(returnedTotal)}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Kassa balansiga qo&apos;shilgan</div>
        </div>
        <div className="surface-card p-3">
          <div className="text-[12px] font-semibold text-slate-600">Boshliqlar qo&apos;lida (Qoldiq)</div>
          <div className={`text-[20px] font-bold tabular-nums mt-1 ${heldTotal > 0 ? "text-amber-700" : "text-slate-900"}`}>
            {formatMoney(heldTotal)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Qaytarilishi kutilayotgan summa</div>
        </div>
        <div className="surface-card p-3">
          <div className="text-[12px] font-semibold text-slate-600">Usul kesimida qo&apos;lda qoldiq</div>
          <div className="mt-1.5 space-y-0.5 text-[12px] tabular-nums">
            <div className="flex justify-between gap-2">
              <span className="text-slate-600">Naqd:</span>
              <span className="font-semibold text-slate-900">{formatMoney(totals?.cash_net_uzs)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-600">Shot:</span>
              <span className="font-semibold text-slate-900">{formatMoney(totals?.bank_net_uzs)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Entry Form Modal (1C Forma Elementa) */}
      <FormaModal
        open={Boolean(canWrite && showForm)}
        title={editingId ? `Boshliq kassa #${editingId} — Tahrirlash` : "Boshliq kassa harakati (Yangi)"}
        subtitle="Ctrl+Enter — saqlash · Esc — yopish"
        maxWidthClass="max-w-4xl"
        onClose={() => {
          setShowForm(false);
          resetDCForm();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFormErr("");
            if (!form.project) return setFormErr("Loyihani tanlang.");
            if (!form.director_name.trim()) return setFormErr("Boshliq ismini kiriting.");
            if (!(Number(form.amount) > 0)) return setFormErr("Summa 0 dan katta bo'lishi kerak.");
            createMut.mutate();
          }}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !createMut.isPending) {
              e.preventDefault();
              e.currentTarget.requestSubmit();
            }
          }}
          className="space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E8F0]">
            <span className="text-[12px] font-semibold text-slate-700">Amal yo&apos;nalishi:</span>
            <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-[#F8FAFC] p-0.5" role="group" aria-label="Amal turi">
              <button
                type="button"
                onClick={() => setForm({ ...form, direction: "TAKE" })}
                className={`px-2.5 py-1 rounded text-[12px] font-semibold inline-flex items-center gap-1 ${
                  form.direction === "TAKE" ? "bg-[#B91C1C] text-white" : "text-slate-700"
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kassadan oldi (-)</span>
              </button>
              <button
                type="button"
                onClick={() => setForm({ ...form, direction: "RETURN" })}
                className={`px-2.5 py-1 rounded text-[12px] font-semibold inline-flex items-center gap-1 ${
                  form.direction === "RETURN" ? "bg-[#107C41] text-white" : "text-slate-700"
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kassaga qaytardi (+)</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="dc-project" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Loyiha *
              </label>
              <CatalogSelect
                kind="project"
                id="dc-project"
                ariaLabel="Loyiha"
                variant="form"
                value={form.project}
                onChange={(v) => setForm({ ...form, project: v })}
                options={projects.map((p) => ({ value: String(p.id), label: p.name, keywords: p.code }))}
              />
            </div>

            <div>
              <label htmlFor="dc-director" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Boshliq F.I.Sh *
              </label>
              <input
                id="dc-director"
                name="director_name"
                list="dc-director-list"
                required
                placeholder="Dilshod aka..."
                value={form.director_name}
                onChange={(e) => setForm({ ...form, director_name: e.target.value })}
                className="excel-input w-full"
              />
              <datalist id="dc-director-list">
                {bossNameSuggestions.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="dc-method" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Usul
              </label>
              <select
                id="dc-method"
                name="payment_method"
                value={form.payment_method}
                onChange={(e) => setForm({ ...form, payment_method: e.target.value as PaymentMethod })}
                className="excel-input w-full bg-white"
              >
                <option value="CASH">Naqd</option>
                <option value="BANK_TRANSFER">Shotdan</option>
              </select>
            </div>

            <div>
              <label htmlFor="dc-currency" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Valyuta / Kurs
              </label>
              <div className="flex items-center gap-1">
                <select
                  id="dc-currency"
                  name="currency"
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}
                  className="excel-input w-[74px] bg-white shrink-0"
                >
                  <option value="UZS">UZS</option>
                  <option value="USD">USD</option>
                </select>
                {form.currency === "USD" ? (
                  <NumericInput
                    id="dc-rate"
                    name="exchange_rate"
                    mode="rate"
                    min={1}
                    value={form.exchange_rate}
                    onValueChange={(v) => setForm({ ...form, exchange_rate: v })}
                    className="excel-input w-full text-right min-w-0"
                  />
                ) : (
                  <span className="excel-input w-full text-center text-slate-500 bg-slate-50 text-[12px]">1 : 1</span>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="dc-amount" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Summa ({form.currency}) *
              </label>
              <NumericInput
                id="dc-amount"
                name="amount"
                mode="currency"
                min={0.01}
                required
                placeholder="0"
                value={form.amount}
                onValueChange={(v) => setForm({ ...form, amount: v })}
                className="excel-input w-full text-right"
              />
            </div>

            <div>
              <label htmlFor="dc-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Sana *
              </label>
              <input
                id="dc-date"
                name="date"
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="excel-input w-full"
              />
            </div>
          </div>

          <div>
            <label htmlFor="dc-notes" className="block text-[11px] font-semibold text-slate-700 mb-1">
              Izoh
            </label>
            <input
              id="dc-notes"
              name="notes"
              type="text"
              placeholder="Masalan: vaqtincha xarajatga oldi / qaytarildi..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="excel-input w-full"
            />
          </div>

          {formErr && (
            <div role="alert" className="rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
              {formErr}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetDCForm();
              }}
              className="excel-btn-secondary"
            >
              Bekor qilish
            </button>
            <button type="submit" disabled={createMut.isPending} className="excel-btn-primary">
              {createMut.isPending ? "Saqlanmoqda..." : "Saqlash (Ctrl+Enter)"}
            </button>
          </div>
        </form>
      </FormaModal>

      {/* Per-Director Cards */}
      {byDirector.length > 0 && (
        <section className="surface-card">
          <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between gap-2">
            <h2 className="font-bold text-[13px] text-slate-900">
              Boshliqlar kesimidagi qoldiq ({byDirector.length} kishi)
            </h2>
            <span className="text-[11px] text-slate-600">Qaytarish uchun tugmani bosing</span>
          </div>
          <div className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {byDirector.map((d) => {
              const held = Number(d.held_uzs);
              return (
                <div
                  key={d.director_name}
                  className="rounded-[6px] border border-[#E2E8F0] bg-white p-3 flex flex-col justify-between gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-[5px] bg-[#ECFDF5] text-[#107C41] flex items-center justify-center shrink-0">
                        <Wallet className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPage(1);
                          setSearch(search === d.director_name ? "" : d.director_name);
                        }}
                        className="font-semibold text-[13px] text-slate-900 hover:text-[#107C41] hover:underline truncate text-left"
                      >
                        {d.director_name}
                      </button>
                    </div>
                    {canWrite && held > 0 && (
                      <button
                        type="button"
                        onClick={() => handleQuickReturn(d.director_name, held)}
                        className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-[#107C41] hover:bg-emerald-100 shrink-0"
                      >
                        Qaytarish
                      </button>
                    )}
                  </div>
                  <div className="pt-2 border-t border-[#E2E8F0] space-y-1 text-[12px] tabular-nums">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Kassadan olgan:</span>
                      <span className="font-semibold text-slate-900">{formatMoney(d.taken_uzs)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Qaytargan:</span>
                      <span className="font-semibold text-[#15803D]">{formatMoney(d.returned_uzs)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-600">Qo&apos;lida qolgan:</span>
                      <span className={`font-bold ${held > 0 ? "text-[#B91C1C]" : "text-slate-600"}`}>
                        {formatMoney(held)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Filter Bar + Table */}
      <section className="surface-card overflow-x-auto">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
            <input
              id="dc-search"
              name="dc_search"
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              aria-label="Boshliq ismi yoki izoh qidirish"
              placeholder="Boshliq ismi, izoh qidirish..."
              className="excel-input text-[12px] pl-8 py-1 bg-white w-full"
            />
          </div>
          <select
            id="dc-filter-dir"
            name="direction_filter"
            aria-label="Amal turi filtri"
            value={directionFilter}
            onChange={(e) => {
              setPage(1);
              setDirectionFilter(e.target.value as "" | "TAKE" | "RETURN");
            }}
            className="excel-input text-[12px] py-1 bg-white"
          >
            <option value="">Amal: Barchasi</option>
            <option value="TAKE">Kassadan olgan (-)</option>
            <option value="RETURN">Kassaga qaytargan (+)</option>
          </select>
          <select
            id="dc-filter-method"
            name="method_filter"
            aria-label="To'lov usuli filtri"
            value={methodFilter}
            onChange={(e) => {
              setPage(1);
              setMethodFilter(e.target.value);
            }}
            className="excel-input text-[12px] py-1 bg-white"
          >
            <option value="">Usul: Barchasi</option>
            <option value="CASH">Naqd</option>
            <option value="BANK_TRANSFER">Shotdan</option>
          </select>
          <DatePeriodPicker
            value={period}
            onChange={(next) => {
              setPage(1);
              setPeriod(next);
            }}
            onExportExcel={() => downloadReport("excel", dcExportParams, `boshliqlar_kassa_${dcSuffix}.xlsx`)}
            onExportPdf={() => downloadReport("pdf", dcExportParams, `boshliqlar_kassa_${dcSuffix}.pdf`)}
          />
          <label htmlFor="dc-show-cancelled" className="inline-flex items-center gap-1.5 text-[12px] text-slate-700 cursor-pointer">
            <input
              id="dc-show-cancelled"
              name="show_cancelled"
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => {
                setPage(1);
                setShowCancelled(e.target.checked);
              }}
            />
            <span>Bekor qilinganlar</span>
          </label>
          {hasFilters && (
            <button type="button" onClick={resetFilters} className="excel-btn-secondary py-1 text-[12px]">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Tozalash</span>
            </button>
          )}
        </div>

        <table className="excel-table">
          <thead>
            <tr>
              <th>№</th>
              <SortableTh label="Sana" field="date" ordering={ordering} onSort={(o) => { setPage(1); setOrdering(o); }} />
              <SortableTh label="Loyiha" field="project__name" ordering={ordering} onSort={(o) => { setPage(1); setOrdering(o); }} />
              <SortableTh label="Boshliq" field="director_name" ordering={ordering} onSort={(o) => { setPage(1); setOrdering(o); }} />
              <SortableTh label="Amal" field="direction" ordering={ordering} onSort={(o) => { setPage(1); setOrdering(o); }} />
              <th>Usul</th>
              <SortableTh label="Summa (UZS)" field="amount_uzs" ordering={ordering} onSort={(o) => { setPage(1); setOrdering(o); }} align="right" />
              <th>Izoh</th>
              {canWrite && <th className="text-right">Amal</th>}
            </tr>
          </thead>
          <tbody>
            {isError ? (
              <tr>
                <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-red-700 bg-red-50">
                  Ma&apos;lumotlarni yuklashda xatolik yuz berdi.{" "}
                  <button type="button" onClick={() => refetch()} className="underline font-semibold ml-1">
                    Qayta yuklash
                  </button>
                </td>
              </tr>
            ) : isLoading ? (
              <tr>
                <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-slate-500">
                  Yuklanmoqda...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={canWrite ? 9 : 8} className="text-center py-6 text-slate-500">
                  Hozircha yozuvlar topilmadi.
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => (
                <tr
                  key={r.id}
                  onDoubleClick={() => {
                    if (!isSuperAdmin || r.is_cancelled) return;
                    setFormErr("");
                    setEditingId(r.id);
                    setForm({
                      project: String(r.project),
                      director_name: r.director_name,
                      direction: r.direction,
                      amount: r.amount,
                      currency: r.currency,
                      exchange_rate: String(Number(r.exchange_rate || defaultRate)),
                      payment_method: r.payment_method,
                      date: r.date,
                      notes: r.notes || "",
                    });
                    setShowForm(true);
                  }}
                  className={`${isSuperAdmin && !r.is_cancelled ? "cursor-pointer " : ""}${r.is_cancelled ? "row-cancelled" : ""}`}
                >
                  <td className="excel-row-num">{(page - 1) * 50 + idx + 1}</td>
                  <td className="whitespace-nowrap tabular-nums">{r.date}</td>
                  <td>{r.project_name}</td>
                  <td className="font-semibold text-slate-900">{r.director_name}</td>
                  <td>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                        r.direction === "TAKE" ? "bg-red-50 text-[#B91C1C]" : "bg-emerald-50 text-[#15803D]"
                      }`}
                    >
                      {r.direction_display}
                    </span>
                  </td>
                  <td>{paymentMethodLabel(r.payment_method)}</td>
                  <td className={`num-cell font-semibold ${r.direction === "TAKE" ? "text-[#B91C1C]" : "text-[#15803D]"}`}>
                    <div>{formatMoney(r.amount_uzs)}</div>
                    {r.currency === "USD" && <div className="text-[11px] text-slate-500">${formatMoney(r.amount)}</div>}
                  </td>
                  <td className="text-[12px] text-slate-600">{r.notes || "-"}</td>
                  {canWrite && (
                    <td className="text-right whitespace-nowrap space-x-1">
                      {!r.is_cancelled ? (
                        <>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setFormErr("");
                                setEditingId(r.id);
                                setForm({
                                  project: String(r.project),
                                  director_name: r.director_name,
                                  direction: r.direction,
                                  amount: r.amount,
                                  currency: r.currency,
                                  exchange_rate: String(Number(r.exchange_rate || defaultRate)),
                                  payment_method: r.payment_method,
                                  date: r.date,
                                  notes: r.notes || "",
                                });
                                setShowForm(true);
                              }}
                              className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11px] font-medium text-[#107C41] hover:bg-emerald-50 rounded"
                            >
                              <Pencil className="w-3 h-3" aria-hidden="true" />
                              <span>Tahrirlash</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCancelErr("");
                              setCancelTarget({
                                id: r.id,
                                label: `Boshliq kassa #${r.id} — ${r.director_name} (${formatMoney(r.amount_uzs)} UZS)`,
                              });
                            }}
                            className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11px] font-medium text-[#B91C1C] hover:bg-red-50 rounded"
                          >
                            <Ban className="w-3 h-3" aria-hidden="true" />
                            <span>Bekor</span>
                          </button>
                        </>
                      ) : (
                        <span className="text-[11px] text-slate-500">{r.cancel_reason}</span>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={6}>
                  SAHIFA JAMI — Olgan: <strong className="text-[#B91C1C]">{formatMoney(pageTaken)}</strong> | Qaytargan:{" "}
                  <strong className="text-[#15803D]">{formatMoney(pageReturned)}</strong>
                </td>
                <td className="num-cell">{formatMoney(pageTaken - pageReturned)}</td>
                <td colSpan={canWrite ? 2 : 1} />
              </tr>
            </tfoot>
          )}
        </table>
        <PaginationBar page={page} totalCount={data?.count ?? 0} onPageChange={setPage} />
      </section>

      <CancelModal
        open={Boolean(cancelTarget)}
        title={cancelTarget?.label ?? ""}
        loading={cancelMut.isPending}
        error={cancelErr}
        onClose={() => setCancelTarget(null)}
        onConfirm={(reason) => {
          if (cancelTarget) cancelMut.mutate({ id: cancelTarget.id, reason });
        }}
      />
    </div>
  );
}
