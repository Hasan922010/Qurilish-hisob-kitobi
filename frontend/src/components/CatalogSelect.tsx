import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { todayISO } from "../utils/format";
import { focusFirstFormField, trapFocusOnTab } from "./ListShell";
import { NumericInput } from "./NumericInput";
import { SearchableSelect, type SelectOption } from "./SearchableSelect";
import type { Brigade, ConstructionProject, ExpenseType, Material, MaterialCategory, Paginated, Supplier } from "../types";

export type CatalogKind = "material" | "supplier" | "project" | "category" | "brigade" | "expense_type";

const CATALOG_META: Record<
  CatalogKind,
  { createLabel: string; modalTitle: string; queryKey: string; endpoint: string }
> = {
  material: {
    createLabel: "Yangi mahsulot qo'shish",
    modalTitle: "Yangi mahsulot qo'shish",
    queryKey: "materials",
    endpoint: "/warehouse/materials/",
  },
  supplier: {
    createLabel: "Yangi yetkazib beruvchi qo'shish",
    modalTitle: "Yangi yetkazib beruvchi qo'shish",
    queryKey: "suppliers",
    endpoint: "/warehouse/suppliers/",
  },
  project: {
    createLabel: "Yangi loyiha qo'shish",
    modalTitle: "Yangi loyiha qo'shish",
    queryKey: "projects",
    endpoint: "/projects/",
  },
  category: {
    createLabel: "Yangi kategoriya qo'shish",
    modalTitle: "Yangi kategoriya qo'shish",
    queryKey: "categories",
    endpoint: "/warehouse/categories/",
  },
  brigade: {
    createLabel: "Yangi brigada qo'shish",
    modalTitle: "Yangi brigada qo'shish",
    queryKey: "brigades",
    endpoint: "/finance/brigades/",
  },
  expense_type: {
    createLabel: "Yangi xarajat turi qo'shish",
    modalTitle: "Yangi xarajat turi qo'shish",
    queryKey: "expense-types",
    endpoint: "/finance/expense-types/",
  },
};

function slugCode(name: string, prefix: string): string {
  const clean = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return clean || `${prefix}_${Date.now().toString().slice(-4)}`;
}

interface QuickCatalogModalProps {
  open: boolean;
  kind: CatalogKind;
  initialName?: string;
  defaultCategoryCode?: string;
  onClose: () => void;
  onCreated: (item: { id: number; name: string; code?: string }) => void;
}

const EMPTY_CATEGORIES: MaterialCategory[] = [];
const EMPTY_PROJECTS: ConstructionProject[] = [];

export function QuickCatalogModal({
  open,
  kind,
  initialName = "",
  defaultCategoryCode = "",
  onClose,
  onCreated,
}: QuickCatalogModalProps) {
  const uid = useId();
  const titleId = `qcm-title-${uid}`;
  const queryClient = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const meta = CATALOG_META[kind];

  const { data: categories = EMPTY_CATEGORIES } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
    enabled: open && kind === "material",
  });
  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
    enabled: open && kind === "brigade",
  });
  const projectsList = projectsData?.results ?? EMPTY_PROJECTS;

  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [codeEdited, setCodeEdited] = useState(false);
  const [form, setForm] = useState(() => ({
    name: initialName,
    code: initialName
      ? slugCode(initialName, kind === "project" ? "PRJ" : kind === "expense_type" ? "EXP" : "CAT")
      : "",
    address: "",
    start_date: todayISO(),
    phone: "",
    contact_person: "",
    project: selectedProjectId ? String(selectedProjectId) : "",
    leader_name: "",
    specialty: "",
    category: "",
    unit: "dona",
    secondary_unit: "",
    secondary_per_unit: "",
    standard_length_m: "",
  }));

  const modalRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    setErr("");
    setCodeEdited(false);
    const matchedCat =
      kind === "material"
        ? (defaultCategoryCode &&
            categories.find((c) => c.code.toUpperCase() === defaultCategoryCode.toUpperCase())) ||
          categories[0]
        : undefined;
    setForm({
      name: initialName,
      code: initialName
        ? slugCode(initialName, kind === "project" ? "PRJ" : kind === "expense_type" ? "EXP" : "CAT")
        : "",
      address: "",
      start_date: todayISO(),
      phone: "",
      contact_person: "",
      project: selectedProjectId
        ? String(selectedProjectId)
        : projectsList[0]
        ? String(projectsList[0].id)
        : "",
      leader_name: "",
      specialty: "",
      category: matchedCat ? String(matchedCat.id) : "",
      unit: matchedCat?.unit_label || "dona",
      secondary_unit: matchedCat?.secondary_unit_label || "",
      secondary_per_unit: "",
      standard_length_m: "",
    });
  }, [open, kind, initialName, defaultCategoryCode, selectedProjectId]);

  useEffect(() => {
    if (!open || kind !== "material" || categories.length === 0) return;
    setForm((prev) => {
      if (prev.category) return prev;
      const matchedCat =
        (defaultCategoryCode &&
          categories.find((c) => c.code.toUpperCase() === defaultCategoryCode.toUpperCase())) ||
        categories[0];
      if (!matchedCat) return prev;
      return {
        ...prev,
        category: String(matchedCat.id),
        unit: matchedCat.unit_label || prev.unit,
        secondary_unit: matchedCat.secondary_unit_label || prev.secondary_unit,
      };
    });
  }, [open, kind, categories, defaultCategoryCode]);

  useEffect(() => {
    if (!open || kind !== "brigade" || projectsList.length === 0) return;
    setForm((prev) =>
      prev.project
        ? prev
        : {
            ...prev,
            project: selectedProjectId ? String(selectedProjectId) : String(projectsList[0].id),
          }
    );
  }, [open, kind, projectsList, selectedProjectId]);

  const prevFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      const formEl = modalRef.current?.querySelector<HTMLElement>("form") ?? null;
      focusFirstFormField(formEl);
    }, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      trapFocusOnTab(modalRef.current, e);
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey, true);
      if (prevFocusRef.current?.isConnected) prevFocusRef.current.focus();
    };
  }, [open]);

  if (!open) return null;

  const updateName = (nextName: string) => {
    setForm((p) => ({
      ...p,
      name: nextName,
      ...(codeEdited || (kind !== "project" && kind !== "category" && kind !== "expense_type")
        ? {}
        : { code: slugCode(nextName, kind === "project" ? "PRJ" : kind === "expense_type" ? "EXP" : "CAT") }),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setErr("");
    if (!form.name.trim()) {
      setErr("Nomini kiriting.");
      return;
    }

    let payload: Record<string, unknown>;
    if (kind === "material") {
      if (!form.category) return setErr("Kategoriyani tanlang.");
      if (!form.unit.trim()) return setErr("Asosiy birlikni kiriting.");
      payload = {
        category: Number(form.category),
        name: form.name.trim(),
        unit: form.unit.trim(),
        secondary_unit: form.secondary_unit.trim(),
        secondary_per_unit:
          form.secondary_unit.trim() && form.secondary_per_unit ? form.secondary_per_unit : "0.000000",
        standard_length_m: form.standard_length_m ? form.standard_length_m : "0.000",
      };
    } else if (kind === "supplier") {
      payload = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        contact_person: form.contact_person.trim(),
      };
    } else if (kind === "project") {
      const code = (form.code.trim() || slugCode(form.name, "PRJ")).toUpperCase();
      if (!form.start_date) return setErr("Boshlanish sanasini kiriting.");
      payload = {
        name: form.name.trim(),
        code,
        address: form.address.trim(),
        floors_count: 9,
        blocks_count: 1,
        start_date: form.start_date,
        budget_limit: "0",
        status: "ACTIVE",
      };
    } else if (kind === "category") {
      const code = (form.code.trim() || slugCode(form.name, "CAT")).toUpperCase().replace(/[^A-Z0-9_]/g, "_");
      if (!form.unit.trim()) return setErr("Asosiy birlikni kiriting.");
      payload = {
        name: form.name.trim(),
        code,
        unit_label: form.unit.trim(),
        secondary_unit_label: form.secondary_unit.trim(),
        is_system: false,
      };
    } else if (kind === "expense_type") {
      const code = (form.code.trim() || slugCode(form.name, "EXP")).toUpperCase().replace(/[^A-Z0-9_]/g, "_");
      payload = {
        name: form.name.trim(),
        code,
        display_order: 50,
      };
    } else {
      if (!form.project) return setErr("Brigada uchun loyihani tanlang.");
      payload = {
        project: Number(form.project),
        name: form.name.trim(),
        leader_name: form.leader_name.trim(),
        specialty: form.specialty.trim(),
        phone: form.phone.trim(),
      };
    }

    setSaving(true);
    try {
      const res = await apiClient.post<Material | Supplier | ConstructionProject | MaterialCategory | Brigade | ExpenseType>(
        meta.endpoint,
        payload
      );
      const created = res.data;
      queryClient.setQueryData([meta.queryKey], (old: unknown) => {
        if (Array.isArray(old)) {
          return old.some((x: { id: number }) => x.id === created.id) ? old : [...old, created];
        }
        if (old && typeof old === "object" && "results" in old && Array.isArray((old as { results: unknown[] }).results)) {
          const typed = old as { results: Array<{ id: number }> };
          return typed.results.some((x) => x.id === created.id)
            ? old
            : { ...typed, results: [...typed.results, created] };
        }
        return old;
      });
      queryClient.invalidateQueries({ queryKey: [meta.queryKey] });
      if (kind === "project" || kind === "category" || kind === "brigade") {
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        queryClient.invalidateQueries({ queryKey: ["worker-payroll"] });
      }
      addToast("success", `"${created.name}" qo'shildi va tanlandi!`);
      onCreated({ id: created.id, name: created.name, code: "code" in created ? created.code : undefined });
      onClose();
    } catch (error) {
      setErr(extractErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const modalContent = (
    <div
      ref={modalRef}
      className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
        e.stopPropagation();
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="surface-card w-full max-w-md bg-white shadow-xl overflow-hidden"
      >
        <div className="px-4 py-2.5 bg-[#107C41] text-white flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-[14px] font-bold">
            {meta.modalTitle}
          </h2>
          <button
            type="button"
            aria-label="Oynani yopish"
            onClick={onClose}
            className="p-1 rounded hover:bg-white/15"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3">
          {err && (
            <div role="alert" className="px-3 py-2 rounded bg-red-50 border border-red-200 text-red-700 text-[12px]">
              {err}
            </div>
          )}

          {kind === "material" && (
            <>
              <div>
                <label htmlFor={`${uid}-cat`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Kategoriya *
                </label>
                <select
                  id={`${uid}-cat`}
                  value={form.category}
                  onChange={(e) => {
                    const cat = categories.find((c) => String(c.id) === e.target.value);
                    setForm((p) => ({
                      ...p,
                      category: e.target.value,
                      unit: cat?.unit_label || p.unit,
                      secondary_unit: cat?.secondary_unit_label || "",
                    }));
                  }}
                  className="excel-input w-full text-[13px]"
                >
                  <option value="">Tanlang...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.unit_label})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label htmlFor={`${uid}-name`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Mahsulot nomi *
                  </label>
                  <input
                    id={`${uid}-name`}
                    type="text"
                    autoFocus
                    placeholder="Masalan: Sement M400"
                    value={form.name}
                    onChange={(e) => updateName(e.target.value)}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-unit`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Birlik *
                  </label>
                  <input
                    id={`${uid}-unit`}
                    type="text"
                    placeholder="dona / tonna / m3"
                    value={form.unit}
                    onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
              <div className="pt-2 border-t border-[#E2E8F0] grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor={`${uid}-sec-unit`} className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Qo&apos;sh. birlik
                  </label>
                  <input
                    id={`${uid}-sec-unit`}
                    type="text"
                    placeholder="qop / metr / m3"
                    value={form.secondary_unit}
                    onChange={(e) => setForm((p) => ({ ...p, secondary_unit: e.target.value }))}
                    className="excel-input w-full text-[12px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-sec-rate`} className="block text-[11px] font-semibold text-slate-600 mb-1">
                    1 {form.unit || "birlik"} = ? {form.secondary_unit || "qo'sh"}
                  </label>
                  <NumericInput
                    id={`${uid}-sec-rate`}
                    mode="factor"
                    min={0}
                    placeholder="0"
                    value={form.secondary_per_unit}
                    onValueChange={(v) => setForm((p) => ({ ...p, secondary_per_unit: v }))}
                    className="excel-input w-full text-[12px] text-right"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-std-len`} className="block text-[11px] font-semibold text-slate-600 mb-1">
                    1 dona uzunlik (m)
                  </label>
                  <NumericInput
                    id={`${uid}-std-len`}
                    mode="quantity"
                    min={0}
                    placeholder="12"
                    value={form.standard_length_m}
                    onValueChange={(v) => setForm((p) => ({ ...p, standard_length_m: v }))}
                    className="excel-input w-full text-[12px] text-right"
                  />
                </div>
              </div>
            </>
          )}

          {kind === "supplier" && (
            <>
              <div>
                <label htmlFor={`${uid}-name`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Yetkazib beruvchi nomi *
                </label>
                <input
                  id={`${uid}-name`}
                  name="name"
                  type="text"
                  data-autofocus="true"
                  autoFocus
                  placeholder="Masalan: Ohangaron Sement Zavodi"
                  value={form.name}
                  onChange={(e) => updateName(e.target.value)}
                  className="excel-input w-full text-[13px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${uid}-phone`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Telefon
                  </label>
                  <NumericInput
                    id={`${uid}-phone`}
                    mode="phone"
                    placeholder="+998 90 ..."
                    value={form.phone}
                    onValueChange={(v) => setForm((p) => ({ ...p, phone: v }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-contact`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Mas&apos;ul shaxs
                  </label>
                  <input
                    id={`${uid}-contact`}
                    type="text"
                    placeholder="F.I.Sh"
                    value={form.contact_person}
                    onChange={(e) => setForm((p) => ({ ...p, contact_person: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
            </>
          )}

          {kind === "project" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label htmlFor={`${uid}-name`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Loyiha nomi *
                  </label>
                  <input
                    id={`${uid}-name`}
                    type="text"
                    autoFocus
                    placeholder="Masalan: Yunusobod Residence"
                    value={form.name}
                    onChange={(e) => updateName(e.target.value)}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-code`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Kod *
                  </label>
                  <input
                    id={`${uid}-code`}
                    type="text"
                    placeholder="PRJ-1"
                    value={form.code}
                    onChange={(e) => {
                      setCodeEdited(true);
                      setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }));
                    }}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${uid}-start`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Boshlanish sanasi *
                  </label>
                  <input
                    id={`${uid}-start`}
                    type="date"
                    value={form.start_date}
                    onChange={(e) => setForm((p) => ({ ...p, start_date: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-addr`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Manzil
                  </label>
                  <input
                    id={`${uid}-addr`}
                    type="text"
                    placeholder="Shahar / tuman"
                    value={form.address}
                    onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
            </>
          )}

          {kind === "category" && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label htmlFor={`${uid}-name`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Kategoriya nomi *
                  </label>
                  <input
                    id={`${uid}-name`}
                    type="text"
                    autoFocus
                    placeholder="Masalan: Izolyatsiya"
                    value={form.name}
                    onChange={(e) => updateName(e.target.value)}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-code`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Kod *
                  </label>
                  <input
                    id={`${uid}-code`}
                    type="text"
                    placeholder="IZOL"
                    value={form.code}
                    onChange={(e) => {
                      setCodeEdited(true);
                      setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }));
                    }}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${uid}-unit`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Asosiy birlik *
                  </label>
                  <input
                    id={`${uid}-unit`}
                    type="text"
                    placeholder="dona / rulon / m2"
                    value={form.unit}
                    onChange={(e) => setForm((p) => ({ ...p, unit: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-sec-unit`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Qo&apos;shimcha birlik
                  </label>
                  <input
                    id={`${uid}-sec-unit`}
                    type="text"
                    placeholder="m2 / kg"
                    value={form.secondary_unit}
                    onChange={(e) => setForm((p) => ({ ...p, secondary_unit: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
            </>
          )}

          {kind === "brigade" && (
            <>
              <div>
                <label htmlFor={`${uid}-proj`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Loyiha *
                </label>
                <select
                  id={`${uid}-proj`}
                  required
                  value={form.project}
                  onChange={(e) => setForm((p) => ({ ...p, project: e.target.value }))}
                  className="excel-input w-full text-[13px] bg-white"
                >
                  <option value="">Loyihani tanlang...</option>
                  {projectsList.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor={`${uid}-name`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Brigada / Usta nomi *
                </label>
                <input
                  id={`${uid}-name`}
                  name="name"
                  type="text"
                  data-autofocus="true"
                  autoFocus
                  placeholder="Masalan: Usta Baxtiyor brigadasi"
                  value={form.name}
                  onChange={(e) => updateName(e.target.value)}
                  className="excel-input w-full text-[13px]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${uid}-spec`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Yo&apos;nalishi / Ishi
                  </label>
                  <input
                    id={`${uid}-spec`}
                    type="text"
                    placeholder="Monolit / G'isht terish"
                    value={form.specialty}
                    onChange={(e) => setForm((p) => ({ ...p, specialty: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-phone`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Telefon
                  </label>
                  <NumericInput
                    id={`${uid}-phone`}
                    mode="phone"
                    placeholder="+998 90 ..."
                    value={form.phone}
                    onValueChange={(v) => setForm((p) => ({ ...p, phone: v }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
              <div>
                <label htmlFor={`${uid}-leader`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Brigadir F.I.Sh
                </label>
                <input
                  id={`${uid}-leader`}
                  type="text"
                  placeholder="Mas'ul usta ismi"
                  value={form.leader_name}
                  onChange={(e) => setForm((p) => ({ ...p, leader_name: e.target.value }))}
                  className="excel-input w-full text-[13px]"
                />
              </div>
            </>
          )}

          {kind === "expense_type" && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label htmlFor={`${uid}-name`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Xarajat turi nomi *
                </label>
                <input
                  id={`${uid}-name`}
                  name="name"
                  type="text"
                  data-autofocus="true"
                  autoFocus
                  placeholder="Masalan: Yoqilg'i / Benzin"
                  value={form.name}
                  onChange={(e) => updateName(e.target.value)}
                  className="excel-input w-full text-[13px]"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-code`} className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Kod *
                </label>
                <input
                  id={`${uid}-code`}
                  type="text"
                  placeholder="YOQILGI"
                  value={form.code}
                  onChange={(e) => {
                    setCodeEdited(true);
                    setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }));
                  }}
                  className="excel-input w-full text-[13px]"
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
            <button type="button" onClick={onClose} className="excel-btn-secondary">
              Bekor qilish
            </button>
            <button type="submit" disabled={saving} className="excel-btn-primary">
              {saving ? "Saqlanmoqda..." : "Saqlash va tanlash"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
}

interface CatalogSelectProps {
  kind: CatalogKind;
  defaultCategoryCode?: string;
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  emptyLabel?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  variant?: "cell" | "form";
  className?: string;
  disabled?: boolean;
}

export function CatalogSelect({
  kind,
  defaultCategoryCode,
  options,
  onChange,
  ...rest
}: CatalogSelectProps) {
  const role = useAuthStore((s) => s.user?.role);
  const canCreate =
    role === "SUPERADMIN" ||
    (role === "OPERATOR" && (kind === "material" || kind === "supplier" || kind === "brigade"));

  const [modalOpen, setModalOpen] = useState(false);
  const [initialName, setInitialName] = useState("");
  const [pendingSelect, setPendingSelect] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingSelect) return;
    if (options.some((o) => o.value === pendingSelect)) {
      onChange(pendingSelect);
      setPendingSelect(null);
      return;
    }
    const timer = window.setTimeout(() => setPendingSelect(null), 2000);
    return () => window.clearTimeout(timer);
  }, [pendingSelect, options, onChange]);

  return (
    <>
      <SearchableSelect
        {...rest}
        options={options}
        onChange={onChange}
        onCreateNew={
          canCreate
            ? (q) => {
                setInitialName(q);
                setModalOpen(true);
              }
            : undefined
        }
        createNewLabel={CATALOG_META[kind].createLabel}
      />
      {canCreate && (
        <QuickCatalogModal
          open={modalOpen}
          kind={kind}
          initialName={initialName}
          defaultCategoryCode={defaultCategoryCode}
          onClose={() => setModalOpen(false)}
          onCreated={(item) =>
            setPendingSelect(kind === "expense_type" && item.code ? item.code : String(item.id))
          }
        />
      )}
    </>
  );
}
