import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, Database, Pencil, Plus, Scale, Search, Trash2 } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { CatalogSelect, QuickCatalogModal } from "../components/CatalogSelect";
import { ConfirmModal } from "../components/ConfirmModal";
import { FormaModal } from "../components/ListShell";
import { NumericInput } from "../components/NumericInput";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { formatQty } from "../utils/format";
import {
  MATERIAL_DENSITIES,
  calcBidirectionalFromMaterial,
  calcCustomMaterialFormula,
  getCalculatorInputUnits,
} from "../utils/materialCalc";
import type { Material, MaterialCategory } from "../types";

type CalcTab = "standard" | "custom";

export function MaterialCalculatorPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const addToast = useUIStore((s) => s.addToast);

  const canCreate = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const isSuperAdmin = user?.role === "SUPERADMIN";

  const [mode, setMode] = useState<CalcTab>("standard");
  const [selectedMatId, setSelectedMatId] = useState("");
  const [inputUnit, setInputUnit] = useState("");
  const [inputQty, setInputQty] = useState("100");

  // Non-standard dimensions state (Og'irlik = Hajm * Zichlik)
  const [shape, setShape] = useState<"box" | "tube">("box");
  const [lenMm, setLenMm] = useState("2500");
  const [widMm, setWidMm] = useState("1250");
  const [thkMm, setThkMm] = useState("4");
  const [wallMm, setWallMm] = useState("2");
  const [densityKgM3, setDensityKgM3] = useState("7850");
  const [pieceCount, setPieceCount] = useState("10");
  const [saveCustomName, setSaveCustomName] = useState("");
  const [saveCustomCatId, setSaveCustomCatId] = useState("");
  const [saveCustomErr, setSaveCustomErr] = useState("");

  // Catalog CRUD table state
  const [catFilter, setCatFilter] = useState("");
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [editingMat, setEditingMat] = useState<Material | null>(null);
  const [editErr, setEditErr] = useState("");
  const [confirmDeleteMat, setConfirmDeleteMat] = useState<Material | null>(null);
  const [editForm, setEditForm] = useState({
    category: "",
    name: "",
    unit: "",
    secondary_unit: "",
    secondary_per_unit: "",
    standard_length_m: "",
    specs: "",
  });

  const { data: materials = [], isLoading } = useQuery<Material[]>({
    queryKey: ["materials"],
    queryFn: async () => (await apiClient.get("/warehouse/materials/")).data,
  });

  const { data: categories = [] } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
  });

  useEffect(() => {
    if (!selectedMatId && materials.length > 0) {
      setSelectedMatId(String(materials[0].id));
      setInputUnit(materials[0].unit);
    }
  }, [materials, selectedMatId]);

  useEffect(() => {
    if (!saveCustomCatId && categories.length > 0) {
      const def = categories.find((c) => c.code === "QURILISH_MAX") ?? categories[0];
      setSaveCustomCatId(String(def.id));
    }
  }, [categories, saveCustomCatId]);

  const selectedMat = useMemo(
    () => materials.find((m) => String(m.id) === selectedMatId),
    [materials, selectedMatId]
  );

  const availableUnits = useMemo(() => getCalculatorInputUnits(selectedMat), [selectedMat]);

  useEffect(() => {
    if (!selectedMat) return;
    if (!availableUnits.some((u) => u.unit.toLowerCase() === inputUnit.toLowerCase())) {
      setInputUnit(selectedMat.unit);
    }
  }, [selectedMat, availableUnits, inputUnit]);

  const standardResult = useMemo(
    () => calcBidirectionalFromMaterial(selectedMat, inputUnit, Number(inputQty || 0)),
    [selectedMat, inputUnit, inputQty]
  );

  const customResult = useMemo(
    () =>
      calcCustomMaterialFormula({
        shape,
        lengthMm: Number(lenMm || 0),
        widthMm: Number(widMm || 0),
        thicknessMm: Number(thkMm || 0),
        wallMm: Number(wallMm || 0),
        densityKgM3: Number(densityKgM3 || 0),
        count: Number(pieceCount || 0),
      }),
    [shape, lenMm, widMm, thkMm, wallMm, densityKgM3, pieceCount]
  );

  const seedMutation = useMutation({
    mutationFn: async () =>
      (await apiClient.post<{ created: number; total: number }>("/warehouse/materials/seed-standards/")).data,
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["materials"] });
      addToast("success", `Standart baza yangilandi: ${res.created} ta yangi, jami ${res.total} ta material.`);
    },
    onError: (err) => addToast("error", extractErrorMessage(err)),
  });

  const saveCustomMutation = useMutation({
    mutationFn: async () => {
      if (!customResult) throw new Error("Avval o'lchamlarni to'g'ri kiriting.");
      if (!saveCustomName.trim()) throw new Error("Saqlash uchun material nomini kiriting.");
      if (!saveCustomCatId) throw new Error("Kategoriyani tanlang.");
      const tonPerPiece = customResult.unitWeightKg / 1000;
      const specText =
        shape === "tube"
          ? `${widMm}x${thkMm}x${wallMm} mm (${lenMm} mm), ${densityKgM3} kg/m3`
          : `${lenMm}x${widMm}x${thkMm} mm, ${densityKgM3} kg/m3 (${customResult.unitVolumeM3} m3/dona)`;
      return (
        await apiClient.post<Material>("/warehouse/materials/", {
          category: Number(saveCustomCatId),
          name: saveCustomName.trim(),
          unit: "dona",
          secondary_unit: "tonna",
          secondary_per_unit: tonPerPiece.toFixed(6),
          standard_length_m: (Number(lenMm) / 1000).toFixed(3),
          specs: specText,
        })
      ).data;
    },
    onSuccess: (created) => {
      setSaveCustomErr("");
      setSaveCustomName("");
      queryClient.invalidateQueries({ queryKey: ["materials"] });
      setSelectedMatId(String(created.id));
      setInputUnit(created.unit);
      addToast("success", `"${created.name}" bazaga saqlandi!`);
    },
    onError: (err) => {
      setSaveCustomErr(err instanceof Error && !("response" in err) ? err.message : extractErrorMessage(err));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editingMat) return;
      return (
        await apiClient.patch<Material>(`/warehouse/materials/${editingMat.id}/`, {
          category: Number(editForm.category),
          name: editForm.name.trim(),
          unit: editForm.unit.trim(),
          secondary_unit: editForm.secondary_unit.trim(),
          secondary_per_unit:
            editForm.secondary_unit.trim() && editForm.secondary_per_unit
              ? editForm.secondary_per_unit
              : "0.000000",
          standard_length_m: editForm.standard_length_m ? editForm.standard_length_m : "0.000",
          specs: editForm.specs.trim(),
        })
      ).data;
    },
    onSuccess: () => {
      setEditErr("");
      setEditingMat(null);
      queryClient.invalidateQueries({ queryKey: ["materials"] });
      queryClient.invalidateQueries({ queryKey: ["category-summary"] });
      queryClient.invalidateQueries({ queryKey: ["desk-recent"] });
      addToast("success", "Material xususiyatlari yangilandi!");
    },
    onError: (err) => setEditErr(extractErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (mat: Material) => apiClient.delete(`/warehouse/materials/${mat.id}/`),
    onSuccess: (_, mat) => {
      if (selectedMatId === String(mat.id)) setSelectedMatId("");
      setConfirmDeleteMat(null);
      queryClient.invalidateQueries({ queryKey: ["materials"] });
      queryClient.invalidateQueries({ queryKey: ["category-summary"] });
      queryClient.invalidateQueries({ queryKey: ["desk-recent"] });
      addToast("warning", "Material o'chirildi!");
    },
    onError: (err) => addToast("error", extractErrorMessage(err)),
  });

  const materialOptions = useMemo(
    () =>
      materials.map((m) => ({
        value: String(m.id),
        label: `[${m.category_name}] ${m.name} (${m.unit}${
          m.secondary_unit && Number(m.secondary_per_unit) > 0
            ? ` · 1=${Number(m.secondary_per_unit)} ${m.secondary_unit}`
            : ""
        })`,
        keywords: `${m.category_code} ${m.specs} ${m.unit} ${m.secondary_unit}`,
      })),
    [materials]
  );

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((m) => {
      if (catFilter && String(m.category) !== catFilter) return false;
      if (q && !`${m.name} ${m.category_name} ${m.specs}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [materials, catFilter, search]);

  const openEditModal = (m: Material) => {
    setEditErr("");
    setEditForm({
      category: String(m.category),
      name: m.name,
      unit: m.unit,
      secondary_unit: m.secondary_unit || "",
      secondary_per_unit: Number(m.secondary_per_unit) > 0 ? String(Number(m.secondary_per_unit)) : "",
      standard_length_m: Number(m.standard_length_m) > 0 ? String(Number(m.standard_length_m)) : "",
      specs: m.specs || "",
    });
    setEditingMat(m);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="surface-card p-3.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[17px] font-bold text-slate-900 flex items-center gap-2">
            <Calculator className="w-4 h-4 text-[#107C41]" aria-hidden="true" />
            <span>Qurilish materiallari kalkulyatori</span>
          </h1>
          <p className="text-[12px] text-slate-600">
            Standart materiallar bazasi (armatura, ugolnik, shveller, dvutavr, truba, list, beton, g&apos;isht, qum, taxta, plita) va nostandart o&apos;lcham formulasi (Og&apos;irlik = Hajm × Zichlik).
          </p>
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={seedMutation.isPending}
              onClick={() => seedMutation.mutate()}
              className="excel-btn-secondary"
            >
              <Database className="w-3.5 h-3.5 text-[#107C41]" aria-hidden="true" />
              <span>{seedMutation.isPending ? "Yuklanmoqda..." : "Standart bazani yuklash"}</span>
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className="excel-btn-primary">
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Yangi material</span>
            </button>
          </div>
        )}
      </div>

      {/* Mode Switcher */}
      <div className="surface-card p-3.5 space-y-3">
        <div className="flex flex-wrap gap-1.5 border-b border-[#E2E8F0] pb-2.5" role="tablist" aria-label="Kalkulyator rejimi">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "standard"}
            onClick={() => setMode("standard")}
            className={mode === "standard" ? "excel-btn-primary" : "excel-btn-secondary"}
          >
            1. Standart materiallar bazasi
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "custom"}
            onClick={() => setMode("custom")}
            className={mode === "custom" ? "excel-btn-primary" : "excel-btn-secondary"}
          >
            2. Nostandart o&apos;lcham (Hajm × Zichlik)
          </button>
        </div>

        {mode === "standard" ? (
          <div className="space-y-3">
            {materials.length === 0 && !isLoading ? (
              <div className="rounded-[6px] border border-amber-300 bg-amber-50 p-3 text-[12.5px] text-amber-900 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Hozircha bazada materiallar yo&apos;q. Tayyor A500C armatura, M150–M400 beton, g&apos;isht va profil trubalarni bir tugma bilan yuklang.
                </span>
                {canCreate && (
                  <button type="button" onClick={() => seedMutation.mutate()} className="excel-btn-primary">
                    Standart bazani yuklash
                  </button>
                )}
              </div>
            ) : null}

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-6">
                <label htmlFor="calc-mat-select" className="block text-[11.5px] font-semibold text-slate-700 mb-1">
                  Materialni tanlang *
                </label>
                <CatalogSelect
                  kind="material"
                  id="calc-mat-select"
                  ariaLabel="Materialni tanlang"
                  variant="form"
                  value={selectedMatId}
                  onChange={(v) => {
                    setSelectedMatId(v);
                    const next = materials.find((m) => String(m.id) === v);
                    if (next) setInputUnit(next.unit);
                  }}
                  options={materialOptions}
                  searchPlaceholder="Armatura, ugolnik, shveller, dvutavr, truba, beton, g'isht..."
                />
              </div>

              <div className="md:col-span-3">
                <label htmlFor="calc-unit-select" className="block text-[11.5px] font-semibold text-slate-700 mb-1">
                  Kiritish birligi *
                </label>
                <select
                  id="calc-unit-select"
                  value={inputUnit}
                  onChange={(e) => setInputUnit(e.target.value)}
                  className="excel-input w-full bg-white text-[13px]"
                >
                  {availableUnits.map((u) => (
                    <option key={u.unit} value={u.unit}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label htmlFor="calc-qty-input" className="block text-[11.5px] font-semibold text-slate-700 mb-1">
                  Miqdor *
                </label>
                <NumericInput
                  id="calc-qty-input"
                  mode="quantity"
                  min={0.001}
                  value={inputQty}
                  onValueChange={setInputQty}
                  className="excel-input w-full text-right text-[13px] font-semibold"
                />
              </div>
            </div>

            {selectedMat && (
              <div className="text-[11.5px] text-slate-600 bg-[#F8FAFC] border border-[#E2E8F0] rounded px-3 py-1.5">
                <strong>Baza koeffitsienti:</strong> 1 {selectedMat.unit}
                {selectedMat.secondary_unit && Number(selectedMat.secondary_per_unit) > 0
                  ? ` = ${Number(selectedMat.secondary_per_unit)} ${selectedMat.secondary_unit}`
                  : ""}
                {Number(selectedMat.standard_length_m) > 0
                  ? ` · 1 dona = ${Number(selectedMat.standard_length_m)} m`
                  : ""}
                {selectedMat.specs ? ` · ${selectedMat.specs}` : ""}
              </div>
            )}

            {standardResult && (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="surface-card p-3 border-t-[3px] border-t-[#107C41]">
                  <div className="text-[11px] font-semibold text-slate-600">Og&apos;irlik (kg)</div>
                  <div className="text-[19px] font-bold text-slate-900 tabular-nums mt-0.5">
                    {standardResult.weightKg !== null ? `${formatQty(standardResult.weightKg)} kg` : "—"}
                  </div>
                </div>
                <div className="surface-card p-3 border-t-[3px] border-t-[#107C41]">
                  <div className="text-[11px] font-semibold text-slate-600">Og&apos;irlik (tonna)</div>
                  <div className="text-[19px] font-bold text-[#107C41] tabular-nums mt-0.5">
                    {standardResult.weightTon !== null ? `${Number(standardResult.weightTon.toFixed(4))} t` : "—"}
                  </div>
                </div>
                <div className="surface-card p-3">
                  <div className="text-[11px] font-semibold text-slate-600">Uzunlik / Hajm</div>
                  <div className="text-[19px] font-bold text-slate-900 tabular-nums mt-0.5">
                    {standardResult.lengthM !== null
                      ? `${formatQty(standardResult.lengthM)} m`
                      : standardResult.volumeM3 !== null
                      ? `${Number(standardResult.volumeM3.toFixed(4))} m³`
                      : `${formatQty(standardResult.baseQuantity)} ${standardResult.baseUnit}`}
                  </div>
                </div>
                <div className="surface-card p-3">
                  <div className="text-[11px] font-semibold text-slate-600">Soni / Asosiy birlik</div>
                  <div className="text-[19px] font-bold text-slate-900 tabular-nums mt-0.5">
                    {standardResult.pieces !== null
                      ? `${formatQty(standardResult.pieces)} dona`
                      : `${formatQty(standardResult.baseQuantity)} ${standardResult.baseUnit}`}
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[5px] border border-[#CBD5E1] bg-[#F1F5F9] p-0.5" role="group" aria-label="Kesim shakli">
                <button
                  type="button"
                  onClick={() => setShape("box")}
                  className={`px-2.5 py-1 rounded text-[12px] font-semibold ${
                    shape === "box" ? "bg-[#107C41] text-white" : "text-slate-700"
                  }`}
                >
                  List / Taxta / Plita (Eni × Bo&apos;yi × Qalinlik)
                </button>
                <button
                  type="button"
                  onClick={() => setShape("tube")}
                  className={`px-2.5 py-1 rounded text-[12px] font-semibold ${
                    shape === "tube" ? "bg-[#107C41] text-white" : "text-slate-700"
                  }`}
                >
                  Profil truba (A × B × Devor)
                </button>
              </div>
            </div>

            {/* Density presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px] font-semibold text-slate-600 flex items-center gap-1">
                <Scale className="w-3.5 h-3.5" aria-hidden="true" /> Zichlik andozalari:
              </span>
              {MATERIAL_DENSITIES.map((d) => (
                <button
                  key={d.code}
                  type="button"
                  onClick={() => setDensityKgM3(String(d.densityKgM3))}
                  className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                    Number(densityKgM3) === d.densityKgM3
                      ? "bg-[#E6F4EA] border-[#107C41] text-[#0F5132]"
                      : "bg-white border-[#CBD5E1] text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {d.name.split(" (")[0]} ({d.densityKgM3})
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div>
                <label htmlFor="c-len" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Uzunlik / Bo&apos;yi (mm)
                </label>
                <NumericInput id="c-len" mode="quantity" min={1} value={lenMm} onValueChange={setLenMm} className="excel-input w-full text-right" />
              </div>
              <div>
                <label htmlFor="c-wid" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {shape === "tube" ? "Eni A (mm)" : "Eni (mm)"}
                </label>
                <NumericInput id="c-wid" mode="quantity" min={0.1} value={widMm} onValueChange={setWidMm} className="excel-input w-full text-right" />
              </div>
              <div>
                <label htmlFor="c-thk" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  {shape === "tube" ? "Balandligi B (mm)" : "Qalinligi (mm)"}
                </label>
                <NumericInput id="c-thk" mode="quantity" min={0.1} value={thkMm} onValueChange={setThkMm} className="excel-input w-full text-right" />
              </div>
              {shape === "tube" && (
                <div>
                  <label htmlFor="c-wall" className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Devor qalinligi (mm)
                  </label>
                  <NumericInput id="c-wall" mode="quantity" min={0.1} value={wallMm} onValueChange={setWallMm} className="excel-input w-full text-right" />
                </div>
              )}
              <div>
                <label htmlFor="c-dens" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Zichlik (kg/m³)
                </label>
                <NumericInput id="c-dens" mode="quantity" min={1} value={densityKgM3} onValueChange={setDensityKgM3} className="excel-input w-full text-right" />
              </div>
              <div>
                <label htmlFor="c-cnt" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Soni (dona)
                </label>
                <NumericInput id="c-cnt" mode="quantity" min={1} value={pieceCount} onValueChange={setPieceCount} className="excel-input w-full text-right font-semibold" />
              </div>
            </div>

            {!customResult &&
              shape === "tube" &&
              Number(lenMm) > 0 &&
              Number(widMm) > 0 &&
              Number(thkMm) > 0 &&
              Number(wallMm) * 2 >= Math.min(Number(widMm), Number(thkMm)) && (
                <div role="alert" className="rounded-[5px] border border-red-300 bg-red-50 px-3 py-2 text-[12px] text-red-800">
                  Devor qalinligi ({wallMm} mm) profildagi eng kichik tomon yarmidan ({Math.min(Number(widMm), Number(thkMm)) / 2} mm) kichik bo&apos;lishi shart.
                </div>
              )}

            {customResult && (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="surface-card p-3">
                    <div className="text-[11px] font-semibold text-slate-600">1 dona hajm / Jami hajm</div>
                    <div className="text-[17px] font-bold text-slate-900 tabular-nums mt-0.5">
                      {customResult.totalVolumeM3} m³
                    </div>
                    <div className="text-[11px] text-slate-600">1 dona: {customResult.unitVolumeM3} m³</div>
                  </div>
                  <div className="surface-card p-3 border-t-[3px] border-t-[#107C41]">
                    <div className="text-[11px] font-semibold text-slate-600">Jami og&apos;irlik (kg)</div>
                    <div className="text-[19px] font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatQty(customResult.totalWeightKg)} kg
                    </div>
                    <div className="text-[11px] text-slate-600">1 dona: {customResult.unitWeightKg} kg</div>
                  </div>
                  <div className="surface-card p-3 border-t-[3px] border-t-[#107C41]">
                    <div className="text-[11px] font-semibold text-slate-600">Jami og&apos;irlik (tonna)</div>
                    <div className="text-[19px] font-bold text-[#107C41] tabular-nums mt-0.5">
                      {customResult.totalWeightTon} t
                    </div>
                  </div>
                  <div className="surface-card p-3">
                    <div className="text-[11px] font-semibold text-slate-600">Formula va uzunlik</div>
                    <div className="text-[14px] font-bold text-slate-800 mt-0.5">Og&apos;irlik = Hajm × Zichlik</div>
                    <div className="text-[11px] text-slate-600">Umumiy uzunlik: {customResult.totalLengthM} m</div>
                  </div>
                </div>

                {canCreate && (
                  <div className="rounded-[6px] border border-[#CBD5E1] bg-[#F8FAFC] p-3 flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[200px]">
                      <label htmlFor="save-custom-name" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Bazaga yangi material sifatida saqlash (Nomi)
                      </label>
                      <input
                        id="save-custom-name"
                        type="text"
                        placeholder={`Masalan: Po'lat list ${lenMm}x${widMm}x${thkMm}`}
                        value={saveCustomName}
                        onChange={(e) => setSaveCustomName(e.target.value)}
                        className="excel-input w-full bg-white text-[12.5px]"
                      />
                    </div>
                    <div className="w-[190px]">
                      <label htmlFor="save-custom-cat" className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Kategoriya
                      </label>
                      <select
                        id="save-custom-cat"
                        value={saveCustomCatId}
                        onChange={(e) => setSaveCustomCatId(e.target.value)}
                        className="excel-input w-full bg-white text-[12.5px]"
                      >
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={saveCustomMutation.isPending}
                      onClick={() => {
                        setSaveCustomErr("");
                        saveCustomMutation.mutate();
                      }}
                      className="excel-btn-primary"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{saveCustomMutation.isPending ? "Saqlanmoqda..." : "Bazaga saqlash"}</span>
                    </button>
                    {saveCustomErr && <div className="w-full text-[12px] text-red-700">{saveCustomErr}</div>}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Materials Catalog CRUD Table */}
      <section className="surface-card">
        <div className="px-3.5 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-[13.5px] text-slate-900">
            Materiallar bazasi ({filteredMaterials.length} ta)
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select
              id="calc-catalog-category-filter"
              name="calc_catalog_category"
              aria-label="Kategoriya bo'yicha filtr"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="excel-input bg-white text-[12px]"
            >
              <option value="">Barcha kategoriyalar</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
              <input
                id="calc-catalog-search"
                name="calc_catalog_search"
                type="text"
                aria-label="Material bazasidan qidirish"
                placeholder="Nomi yoki xususiyati..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="excel-input pl-8 text-[12px] w-full bg-white"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="excel-table">
            <thead>
              <tr>
                <th>Kategoriya</th>
                <th>Material nomi</th>
                <th>Asosiy birlik</th>
                <th>Koeffitsient / Solishtirma</th>
                <th>1 dona uzunlik</th>
                <th>Xususiyatlari (Specs)</th>
                <th className="text-center">Amal</th>
              </tr>
            </thead>
            <tbody>
              {filteredMaterials.map((m) => (
                <tr key={m.id}>
                  <td className="text-[12px] text-slate-600">{m.category_name}</td>
                  <td className="font-semibold text-slate-900">{m.name}</td>
                  <td>{m.unit}</td>
                  <td className="tabular-nums text-[12px]">
                    {m.secondary_unit && Number(m.secondary_per_unit) > 0
                      ? `1 ${m.unit} = ${Number(m.secondary_per_unit)} ${m.secondary_unit}`
                      : "—"}
                  </td>
                  <td className="tabular-nums text-[12px]">
                    {Number(m.standard_length_m) > 0 ? `${Number(m.standard_length_m)} m` : "—"}
                  </td>
                  <td className="text-[12px] text-slate-600">{m.specs || "—"}</td>
                  <td>
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMode("standard");
                          setSelectedMatId(String(m.id));
                          setInputUnit(m.unit);
                        }}
                        className="px-2 py-0.5 rounded border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#107C41] hover:bg-emerald-50"
                      >
                        Hisoblash
                      </button>
                      {isSuperAdmin && (
                        <>
                          <button
                            type="button"
                            aria-label={`${m.name}ni tahrirlash`}
                            onClick={() => openEditModal(m)}
                            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center p-1.5 rounded border border-[#CBD5E1] bg-white text-slate-700 hover:bg-slate-100"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`${m.name}ni o'chirish`}
                            onClick={() => setConfirmDeleteMat(m)}
                            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center p-1.5 rounded border border-red-200 bg-white text-[#B91C1C] hover:bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredMaterials.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-6 text-slate-500">
                    {isLoading ? "Yuklanmoqda..." : "Materiallar topilmadi"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {canCreate && (
        <QuickCatalogModal
          open={createOpen}
          kind="material"
          onClose={() => setCreateOpen(false)}
          onCreated={(item) => setSelectedMatId(String(item.id))}
        />
      )}

      <FormaModal
        open={Boolean(editingMat)}
        title="Materialni tahrirlash"
        onClose={() => setEditingMat(null)}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setEditErr("");
            updateMutation.mutate();
          }}
          className="space-y-3"
        >
          {editErr && (
            <div role="alert" className="px-3 py-2 rounded bg-red-50 border border-red-200 text-red-700 text-[12px]">
              {editErr}
            </div>
          )}
              <div>
                <label htmlFor="em-cat" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Kategoriya *
                </label>
                <select
                  id="em-cat"
                  value={editForm.category}
                  onChange={(e) => setEditForm((p) => ({ ...p, category: e.target.value }))}
                  className="excel-input w-full text-[13px]"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label htmlFor="em-name" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Nomi *
                  </label>
                  <input
                    id="em-name"
                    type="text"
                    value={editForm.name}
                    onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
                <div>
                  <label htmlFor="em-unit" className="block text-[12px] font-semibold text-slate-700 mb-1">
                    Birlik *
                  </label>
                  <input
                    id="em-unit"
                    type="text"
                    value={editForm.unit}
                    onChange={(e) => setEditForm((p) => ({ ...p, unit: e.target.value }))}
                    className="excel-input w-full text-[13px]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label htmlFor="em-sec-u" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Qo&apos;sh. birlik
                  </label>
                  <input
                    id="em-sec-u"
                    type="text"
                    value={editForm.secondary_unit}
                    onChange={(e) => setEditForm((p) => ({ ...p, secondary_unit: e.target.value }))}
                    className="excel-input w-full text-[12px]"
                  />
                </div>
                <div>
                  <label htmlFor="em-sec-f" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Koeffitsient
                  </label>
                  <NumericInput
                    id="em-sec-f"
                    mode="factor"
                    min={0}
                    value={editForm.secondary_per_unit}
                    onValueChange={(v) => setEditForm((p) => ({ ...p, secondary_per_unit: v }))}
                    className="excel-input w-full text-[12px] text-right"
                  />
                </div>
                <div>
                  <label htmlFor="em-len" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    1 dona (m)
                  </label>
                  <NumericInput
                    id="em-len"
                    mode="quantity"
                    min={0}
                    value={editForm.standard_length_m}
                    onValueChange={(v) => setEditForm((p) => ({ ...p, standard_length_m: v }))}
                    className="excel-input w-full text-[12px] text-right"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="em-specs" className="block text-[12px] font-semibold text-slate-700 mb-1">
                  Xususiyatlari (Specs)
                </label>
                <input
                  id="em-specs"
                  type="text"
                  value={editForm.specs}
                  onChange={(e) => setEditForm((p) => ({ ...p, specs: e.target.value }))}
                  className="excel-input w-full text-[12.5px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button type="button" onClick={() => setEditingMat(null)} className="excel-btn-secondary">
                  Bekor qilish
                </button>
                <button type="submit" disabled={updateMutation.isPending} className="excel-btn-primary">
                  {updateMutation.isPending ? "Saqlanmoqda..." : "Saqlash"}
                </button>
              </div>
            </form>
      </FormaModal>

      <ConfirmModal
        open={Boolean(confirmDeleteMat)}
        title="Materialni o'chirish"
        message={confirmDeleteMat ? `"${confirmDeleteMat.name}" materialini katalogdan o'chirasizmi?` : ""}
        confirmLabel="Ha, o'chirish"
        loading={deleteMutation.isPending}
        onClose={() => setConfirmDeleteMat(null)}
        onConfirm={() => {
          if (confirmDeleteMat) deleteMutation.mutate(confirmDeleteMat);
        }}
      />
    </div>
  );
}
