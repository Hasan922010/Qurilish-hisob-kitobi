import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiClient, extractErrorMessage } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import type { Brigade, ConstructionProject, Paginated } from "../types";
import { FormaModal } from "./ListShell";
import { NumericInput } from "./NumericInput";

export interface BrigadeEditValue {
  id: number;
  project: string;
  name: string;
  leader_name: string;
  phone: string;
  specialty: string;
}

interface BrigadeEditModalProps {
  value: BrigadeEditValue | null;
  idPrefix?: string;
  onChange: (next: BrigadeEditValue | null) => void;
  onClose: () => void;
}

export function BrigadeEditModal({ value, idPrefix = "be", onChange, onClose }: BrigadeEditModalProps) {
  const queryClient = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  const [err, setErr] = useState("");

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
    enabled: Boolean(value),
  });
  const projects = projectsData?.results ?? [];

  const updateMut = useMutation({
    mutationFn: async (b: BrigadeEditValue) =>
      apiClient.patch<Brigade>(`/finance/brigades/${b.id}/`, {
        project: b.project ? Number(b.project) : null,
        name: b.name.trim(),
        leader_name: b.leader_name.trim(),
        phone: b.phone.trim(),
        specialty: b.specialty.trim(),
      }),
    onSuccess: () => {
      setErr("");
      onClose();
      queryClient.invalidateQueries({ queryKey: ["brigades"] });
      queryClient.invalidateQueries({ queryKey: ["worker-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["daily-expenses"] });
      queryClient.invalidateQueries({ queryKey: ["desk-recent"] });
      addToast("success", "Brigada ma'lumotlari yangilandi!");
    },
    onError: (error) => setErr(extractErrorMessage(error)),
  });

  const handleClose = () => {
    setErr("");
    onClose();
  };

  return (
    <FormaModal
      open={Boolean(value)}
      title="Brigadani tahrirlash"
      onClose={handleClose}
      maxWidthClass="max-w-md"
    >
      {value && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setErr("");
            if (!value.project) {
              setErr("Brigada uchun loyihani tanlang.");
              return;
            }
            if (!value.name.trim()) {
              setErr("Brigada nomi majburiy.");
              return;
            }
            updateMut.mutate(value);
          }}
          className="space-y-3"
        >
          {err && (
            <div role="alert" className="text-[12px] text-[#B91C1C] bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
              {err}
            </div>
          )}
          <div>
            <label htmlFor={`${idPrefix}-project`} className="block text-[12px] font-semibold text-slate-700 mb-1">
              Loyiha *
            </label>
            <select
              id={`${idPrefix}-project`}
              name="project"
              required
              value={value.project}
              onChange={(e) => onChange({ ...value, project: e.target.value })}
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
            <label htmlFor={`${idPrefix}-name`} className="block text-[12px] font-semibold text-slate-700 mb-1">
              Brigada nomi *
            </label>
            <input
              id={`${idPrefix}-name`}
              name="name"
              required
              value={value.name}
              onChange={(e) => onChange({ ...value, name: e.target.value })}
              className="excel-input w-full"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label htmlFor={`${idPrefix}-spec`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                Yo&apos;nalishi
              </label>
              <input
                id={`${idPrefix}-spec`}
                name="specialty"
                value={value.specialty}
                onChange={(e) => onChange({ ...value, specialty: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor={`${idPrefix}-phone`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                Telefon
              </label>
              <NumericInput
                id={`${idPrefix}-phone`}
                name="phone"
                mode="phone"
                placeholder="+998 90 123 45 67"
                value={value.phone}
                onValueChange={(v) => onChange({ ...value, phone: v })}
                className="excel-input w-full"
              />
            </div>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-leader`} className="block text-[12px] font-semibold text-slate-700 mb-1">
              Brigadir / Usta boshi
            </label>
            <input
              id={`${idPrefix}-leader`}
              name="leader_name"
              value={value.leader_name}
              onChange={(e) => onChange({ ...value, leader_name: e.target.value })}
              className="excel-input w-full"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button type="button" onClick={handleClose} className="excel-btn-secondary">
              Bekor
            </button>
            <button type="submit" disabled={updateMut.isPending} className="excel-btn-primary">
              {updateMut.isPending ? "Saqlanmoqda..." : "Saqlash"}
            </button>
          </div>
        </form>
      )}
    </FormaModal>
  );
}
