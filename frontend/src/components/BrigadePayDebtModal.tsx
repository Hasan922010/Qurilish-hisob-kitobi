import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Plus } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, todayISO } from "../utils/format";
import { CatalogSelect } from "./CatalogSelect";
import { FormaModal } from "./ListShell";
import { NumericInput } from "./NumericInput";
import type { Brigade, ConstructionProject, Paginated, PaymentMethod } from "../types";

export interface BrigadePayTarget {
  brigade_id: number | null;
  project?: number | null;
  name: string;
  debt_uzs: string | number;
  mode?: "pay" | "accrue";
}

interface BrigadeCardActionsProps {
  brigade: {
    brigade_id: number | null;
    project?: number | null;
    name: string;
    debt_uzs: string | number;
  };
  selectedProjectId: number | null;
  onSelect: (target: BrigadePayTarget) => void;
}

/** Pair of quick-action buttons shown at the bottom of each brigade summary card. */
export function BrigadeCardActions({ brigade, selectedProjectId, onSelect }: BrigadeCardActionsProps) {
  const debt = Number(brigade.debt_uzs);
  const openModal = (mode: "accrue" | "pay") =>
    onSelect({
      brigade_id: brigade.brigade_id,
      project: brigade.project ?? selectedProjectId,
      name: brigade.name,
      debt_uzs: brigade.debt_uzs,
      mode,
    });

  return (
    <div className="grid grid-cols-2 gap-1.5">
      <button
        type="button"
        onClick={() => openModal("accrue")}
        className="inline-flex items-center justify-center gap-1 min-h-[28px] px-2 py-1 rounded text-[11.5px] font-semibold border border-[#107C41] bg-[#ECFDF5] text-[#0B5C2F] hover:bg-[#D1FAE5] transition-colors"
      >
        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">Oylik hisoblash</span>
      </button>
      <button
        type="button"
        onClick={() => openModal("pay")}
        className={`inline-flex items-center justify-center gap-1 min-h-[28px] px-2 py-1 rounded text-[11.5px] font-semibold transition-colors ${
          debt > 0
            ? "bg-[#107C41] text-white hover:bg-[#0B5C2F]"
            : "border border-[#CBD5E1] bg-[#F8FAFC] text-slate-700 hover:bg-slate-100"
        }`}
      >
        <Banknote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">Qarzni to&apos;lash</span>
      </button>
    </div>
  );
}

interface BrigadePayDebtModalProps {
  target: BrigadePayTarget | null;
  brigades: Brigade[];
  onClose: () => void;
}

export function BrigadePayDebtModal({ target, brigades, onClose }: BrigadePayDebtModalProps) {
  const queryClient = useQueryClient();
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);

  const isAccrue = target?.mode === "accrue";
  const open = Boolean(target);
  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
    enabled: open,
  });
  const projects = projectsData?.results ?? [];

  const [project, setProject] = useState("");
  const [brigadeId, setBrigadeId] = useState("");
  const [workerName, setWorkerName] = useState("");
  const [date, setDate] = useState(todayISO());
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");

  const { data: scopedBrigades } = useQuery<Brigade[]>({
    queryKey: ["brigades", project || null],
    queryFn: async () =>
      (await apiClient.get("/finance/brigades/", { params: { project } })).data,
    enabled: open && Boolean(project),
  });
  const brigadeList = scopedBrigades ?? brigades;

  useEffect(() => {
    if (!target) return;
    setErr("");
    const defProj = target.project
      ? String(target.project)
      : selectedProjectId
      ? String(selectedProjectId)
      : projects[0]
      ? String(projects[0].id)
      : "";
    setProject(defProj);
    setBrigadeId(target.brigade_id !== null ? String(target.brigade_id) : "");
    setWorkerName(target.name);
    setDate(todayISO());
    const debtNum = Number(target.debt_uzs);
    setAmount(target.mode !== "accrue" && debtNum > 0 ? String(Math.round(debtNum * 100) / 100) : "");
    setPaymentMethod("CASH");
    setNotes("");
  }, [target, selectedProjectId]);

  useEffect(() => {
    if (!target || project || projects.length === 0) return;
    setProject(String(projects[0].id));
  }, [target, project, projects]);

  const payMutation = useMutation({
    mutationFn: async () => {
      const selectedBr = brigadeList.find((b) => String(b.id) === brigadeId);
      return (
        await apiClient.post("/finance/payroll/", {
          project: Number(project),
          brigade: brigadeId ? Number(brigadeId) : null,
          worker_or_brigade_name: selectedBr?.name || workerName,
          work_description: notes.trim() || (isAccrue ? "Oylik hisoblash" : "Qarz to'lovi"),
          accrued_amount_uzs: isAccrue ? amount : "0.00",
          paid_amount_uzs: isAccrue ? "0.00" : amount,
          currency: "UZS",
          exchange_rate: "1.00",
          payment_method: paymentMethod,
          date,
          notes: notes.trim(),
        })
      ).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["worker-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["daily-expenses"] });
      queryClient.invalidateQueries({ queryKey: ["brigades"] });
      addToast("success", isAccrue ? "Brigada oyligi hisoblandi!" : "Brigada qarzi to'landi!");
      onClose();
    },
    onError: (error) => setErr(extractErrorMessage(error)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!project) return setErr("Loyihani tanlang.");
    if (!brigadeId && !workerName.trim()) return setErr("Brigadani tanlang.");
    if (!date) return setErr(isAccrue ? "Hisoblash sanasini kiriting." : "To'lov sanasini kiriting.");
    if (!(Number(amount) > 0))
      return setErr(
        isAccrue ? "Hisoblanadigan summa 0 dan katta bo'lishi kerak." : "To'lov summasi 0 dan katta bo'lishi kerak."
      );
    payMutation.mutate();
  };

  const debtNum = Number(target?.debt_uzs ?? 0);

  return (
    <FormaModal
      open={open}
      title={isAccrue ? "Brigada oyligini hisoblash" : "Brigada qarzini to'lash"}
      subtitle={target?.name}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      {target && (
        <form onSubmit={handleSubmit} className="space-y-3">
          {err && (
            <div role="alert" className="text-[12px] text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
              {err}
            </div>
          )}

          <div>
            <label htmlFor="bpd-project" className="block text-[12px] font-semibold text-slate-700 mb-1">
              Loyiha *
            </label>
            <select
              id="bpd-project"
              required
              value={project}
              onChange={(e) => {
                const nextProj = e.target.value;
                setProject(nextProj);
                if (nextProj !== project) {
                  setBrigadeId("");
                  setWorkerName("");
                }
              }}
              className="excel-input w-full bg-white"
            >
              <option value="">Loyihani tanlang...</option>
              {projects.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bpd-brigade" className="block text-[12px] font-semibold text-slate-700 mb-1">
              Brigada *
            </label>
            <CatalogSelect
              kind="brigade"
              id="bpd-brigade"
              ariaLabel="Brigada nomi"
              variant="form"
              value={brigadeId}
              onChange={(v) => {
                setBrigadeId(v);
                const br = brigadeList.find((x) => String(x.id) === v);
                if (br) setWorkerName(br.name);
              }}
              emptyLabel={workerName || "Brigada tanlang..."}
              searchPlaceholder="Brigada izlash..."
              options={brigadeList.map((b) => ({
                value: String(b.id),
                label: b.specialty ? `${b.name} (${b.specialty})` : b.name,
                keywords: `${b.leader_name} ${b.phone} ${b.project_name || ""}`,
              }))}
            />
          </div>

          <div className={isAccrue ? "" : "grid grid-cols-2 gap-2.5"}>
            <div>
              <label htmlFor="bpd-date" className="block text-[12px] font-semibold text-slate-700 mb-1">
                {isAccrue ? "Hisoblash sanasi *" : "To'lov sanasi *"}
              </label>
              <input
                id="bpd-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="excel-input w-full"
              />
            </div>
            {!isAccrue && (
              <div>
                <label htmlFor="bpd-method" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  To&apos;lov usuli
                </label>
                <select
                  id="bpd-method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="excel-input w-full bg-white"
                >
                  <option value="CASH">Naqd pul</option>
                  <option value="BANK_TRANSFER">Shotdan</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label htmlFor="bpd-amount" className="text-[12px] font-semibold text-slate-700">
                {isAccrue ? "Hisoblanadigan summa (UZS) *" : "To'lov summasi (UZS) *"}
              </label>
              {debtNum > 0 && (
                <span className="text-[11px] font-medium text-[#B91C1C] tabular-nums">
                  Joriy qarz: {formatMoney(debtNum)}
                </span>
              )}
            </div>
            <NumericInput
              id="bpd-amount"
              data-autofocus="true"
              mode="currency"
              min={0.01}
              autoFocus
              required
              placeholder="0"
              value={amount}
              onValueChange={setAmount}
              className="excel-input w-full text-right font-semibold"
            />
          </div>

          <div>
            <label htmlFor="bpd-notes" className="block text-[12px] font-semibold text-slate-700 mb-1">
              Izoh
            </label>
            <input
              id="bpd-notes"
              type="text"
              placeholder={isAccrue ? "Oylik hisoblash" : "Qarz to'lovi"}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="excel-input w-full"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button type="button" onClick={onClose} className="excel-btn-secondary">
              Bekor
            </button>
            <button type="submit" disabled={payMutation.isPending} className="excel-btn-primary">
              {payMutation.isPending ? "Saqlanmoqda..." : isAccrue ? "Saqlash" : "To'lash"}
            </button>
          </div>
        </form>
      )}
    </FormaModal>
  );
}
