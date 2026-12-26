import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, Pencil, Plus, Trash2 } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { ConfirmModal } from "../components/ConfirmModal";
import { FormaModal, useInsertHotkey } from "../components/ListShell";
import { NumericInput } from "../components/NumericInput";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import {
  calcCubicFromDimsMm,
  calcRebarMetersPerTon,
  calcRebarTon,
  calcTonFromKg,
  inferSmartCalcMode,
  parseSpecsHintFromName,
  type SmartCalcMode,
} from "../utils/materialCalc";
import { formatMoney, roleLabel, todayISO } from "../utils/format";
import type {
  Brigade,
  ConstructionProject,
  ExpenseType,
  Material,
  MaterialCategory,
  Paginated,
  Supplier,
  User,
  UserRole,
} from "../types";

export function AdminPanelPage() {
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const addToast = useUIStore((s) => s.addToast);
  const [section, setSection] = useState<"projects" | "users" | "suppliers" | "materials" | "expense-types" | "brigades">("projects");
  const [modalMode, setModalMode] = useState<null | "project" | "user" | "category" | "material" | "supplier" | "expense-type" | "brigade">(null);
  const [err, setErr] = useState("");
  const [confirmTarget, setConfirmTarget] = useState<{
    title: string;
    message: string;
    danger?: boolean;
    confirmLabel?: string;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const modalAlert = err ? (
    <div role="alert" className="md:col-span-2 rounded-[5px] border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
      {err}
    </div>
  ) : null;

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
  });
  const { data: usersData } = useQuery<Paginated<User>>({
    queryKey: ["admin-users"],
    queryFn: async () => (await apiClient.get("/auth/users/", { params: { page_size: 500 } })).data,
  });
  const { data: categories } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
  });
  const { data: materials } = useQuery<Material[]>({
    queryKey: ["materials"],
    queryFn: async () => (await apiClient.get("/warehouse/materials/")).data,
  });
  const { data: suppliersData } = useQuery<Paginated<Supplier>>({
    queryKey: ["suppliers"],
    queryFn: async () => (await apiClient.get("/warehouse/suppliers/", { params: { page_size: 500 } })).data,
  });
  const { data: expenseTypes } = useQuery<ExpenseType[]>({
    queryKey: ["expense-types"],
    queryFn: async () => (await apiClient.get("/finance/expense-types/")).data,
  });
  const { data: brigades } = useQuery<Brigade[]>({
    queryKey: ["brigades", selectedProjectId],
    queryFn: async () =>
      (await apiClient.get("/finance/brigades/", { params: { project: selectedProjectId || undefined } })).data,
  });

  const [projForm, setProjForm] = useState<{
    name: string;
    code: string;
    address: string;
    floors_count: string;
    blocks_count: string;
    start_date: string;
    budget_limit: string;
    status: ConstructionProject["status"];
  }>({
    name: "",
    code: "",
    address: "",
    floors_count: "12",
    blocks_count: "2",
    start_date: todayISO(),
    budget_limit: "0",
    status: "ACTIVE",
  });
  const [editingProjId, setEditingProjId] = useState<number | null>(null);

  const [userForm, setUserForm] = useState({
    username: "",
    full_name: "",
    phone: "",
    role: "OPERATOR" as UserRole,
    password: "",
    is_active: true,
    assigned_projects: [] as number[],
  });
  const [editingUserId, setEditingUserId] = useState<number | null>(null);

  const [catForm, setCatForm] = useState({
    code: "",
    name: "",
    unit_label: "dona",
    secondary_unit_label: "",
  });
  const [editingCatId, setEditingCatId] = useState<number | null>(null);

  const [matForm, setMatForm] = useState({
    category: "",
    name: "",
    unit: "dona",
    secondary_unit: "",
    secondary_per_unit: "",
    specs: "",
    standard_length_m: "",
    min_stock_alert: "0",
  });
  const [editingMatId, setEditingMatId] = useState<number | null>(null);
  const [calcMode, setCalcMode] = useState<SmartCalcMode>("weight");
  const [calcDims, setCalcDims] = useState({
    lenMm: "",
    widMm: "",
    hgtMm: "",
    kg: "",
    diameterMm: "",
    lengthM: "1",
  });

  const [supForm, setSupForm] = useState({
    name: "",
    phone: "",
    inn: "",
    contact_person: "",
    notes: "",
  });
  const [editingSupId, setEditingSupId] = useState<number | null>(null);

  const [expTypeForm, setExpTypeForm] = useState({
    code: "",
    name: "",
    display_order: "10",
  });
  const [editingExpTypeId, setEditingExpTypeId] = useState<number | null>(null);

  const [brigadeForm, setBrigadeForm] = useState({
    project: selectedProjectId ? String(selectedProjectId) : "",
    name: "",
    specialty: "",
    leader_name: "",
    phone: "",
  });
  const [editingBrigadeId, setEditingBrigadeId] = useState<number | null>(null);

  const resetProjForm = () => {
    setEditingProjId(null);
    setProjForm({
      name: "",
      code: "",
      address: "",
      floors_count: "12",
      blocks_count: "2",
      start_date: todayISO(),
      budget_limit: "0",
      status: "ACTIVE",
    });
    setModalMode(null);
  };

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    const payload = {
      ...projForm,
      floors_count: Number(projForm.floors_count),
      blocks_count: Number(projForm.blocks_count),
    };
    try {
      if (editingProjId) {
        await apiClient.patch(`/projects/${editingProjId}/`, payload);
        addToast("success", "Loyiha ma'lumotlari yangilandi!");
      } else {
        await apiClient.post("/projects/", payload);
        addToast("success", "Yangi qurilish loyihasi qo'shildi!");
      }
      resetProjForm();
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["daily-expenses"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const deleteProject = (p: ConstructionProject) => {
    setConfirmTarget({
      title: "Loyihani o'chirish",
      message: `"${p.name}" loyihasini o'chirishni tasdiqlaysizmi?`,
      confirmLabel: "Ha, o'chirish",
      danger: true,
      run: async () => {
        await apiClient.delete(`/projects/${p.id}/`);
        addToast("warning", "Loyiha o'chirildi!");
        if (editingProjId === p.id) resetProjForm();
        queryClient.invalidateQueries({ queryKey: ["projects"] });
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      },
    });
  };

  const resetUserForm = () => {
    setEditingUserId(null);
    setUserForm({
      username: "",
      full_name: "",
      phone: "",
      role: "OPERATOR",
      password: "",
      is_active: true,
      assigned_projects: [],
    });
    setModalMode(null);
  };

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      if (editingUserId) {
        const payload: Record<string, unknown> = {
          username: userForm.username,
          full_name: userForm.full_name,
          phone: userForm.phone,
          role: userForm.role,
          is_active: userForm.is_active,
          assigned_projects: userForm.role === "PROJECT_MANAGER" ? userForm.assigned_projects : [],
        };
        if (userForm.password.trim()) {
          payload.password = userForm.password;
        }
        await apiClient.patch(`/auth/users/${editingUserId}/`, payload);
        addToast("success", "Foydalanuvchi ma'lumotlari yangilandi!");
      } else {
        await apiClient.post("/auth/users/", userForm);
        addToast("success", "Yangi foydalanuvchi yaratildi!");
      }
      resetUserForm();
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const toggleUserActive = (u: User) => {
    const actionLabel = u.is_active ? "faolsizlantirish" : "faollashtirish";
    setConfirmTarget({
      title: u.is_active ? "Hisobni faolsizlantirish" : "Hisobni faollashtirish",
      message: `"${u.full_name || u.username}" hisobini ${actionLabel}ni tasdiqlaysizmi?`,
      confirmLabel: u.is_active ? "Faolsizlantirish" : "Faollashtirish",
      danger: u.is_active,
      run: async () => {
        await apiClient.patch(`/auth/users/${u.id}/`, { is_active: !u.is_active });
        addToast("success", u.is_active ? "Foydalanuvchi faolsizlantirildi!" : "Foydalanuvchi faollashtirildi!");
        queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      },
    });
  };

  const resetCatForm = () => {
    setEditingCatId(null);
    setCatForm({ code: "", name: "", unit_label: "dona", secondary_unit_label: "" });
    setModalMode(null);
  };

  const createCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      if (editingCatId) {
        await apiClient.patch(`/warehouse/categories/${editingCatId}/`, {
          name: catForm.name,
          unit_label: catForm.unit_label,
          secondary_unit_label: catForm.secondary_unit_label,
        });
        addToast("success", "Kategoriya yangilandi!");
      } else {
        await apiClient.post("/warehouse/categories/", {
          ...catForm,
          code: catForm.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
          is_system: false,
        });
        addToast("success", "Yangi material kategoriyasi qo'shildi!");
      }
      resetCatForm();
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["materials"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const deleteCategory = (c: MaterialCategory) => {
    setConfirmTarget({
      title: "Kategoriyani o'chirish",
      message: `"${c.name}" kategoriyasini o'chirishni tasdiqlaysizmi?`,
      confirmLabel: "Ha, o'chirish",
      danger: true,
      run: async () => {
        await apiClient.delete(`/warehouse/categories/${c.id}/`);
        addToast("warning", "Kategoriya o'chirildi!");
        if (editingCatId === c.id) resetCatForm();
        queryClient.invalidateQueries({ queryKey: ["categories"] });
        queryClient.invalidateQueries({ queryKey: ["materials"] });
        queryClient.invalidateQueries({ queryKey: ["category-summary"] });
        queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      },
    });
  };

  const resetMatForm = () => {
    setEditingMatId(null);
    setMatForm({
      category: "",
      name: "",
      unit: "dona",
      secondary_unit: "",
      secondary_per_unit: "",
      specs: "",
      standard_length_m: "",
      min_stock_alert: "0",
    });
    setCalcDims({ lenMm: "", widMm: "", hgtMm: "", kg: "", diameterMm: "", lengthM: "1" });
    setModalMode(null);
  };

  const applySmartCalc = (mode: SmartCalcMode, nextDims: typeof calcDims, unitOverride?: string) => {
    setCalcDims(nextDims);
    if (mode === "cubic") {
      const m3 = calcCubicFromDimsMm(Number(nextDims.lenMm), Number(nextDims.widMm), Number(nextDims.hgtMm));
      if (m3 > 0) {
        const lenMeters = Number(nextDims.lenMm) >= 1000 ? String(Number(nextDims.lenMm) / 1000) : "";
        setMatForm((prev) => ({
          ...prev,
          secondary_unit: "kub",
          secondary_per_unit: String(m3),
          specs: `${nextDims.lenMm}x${nextDims.widMm}x${nextDims.hgtMm} mm`,
          ...(lenMeters ? { standard_length_m: lenMeters } : {}),
        }));
      }
    } else if (mode === "weight") {
      const tons = calcTonFromKg(Number(nextDims.kg));
      if (tons > 0) {
        setMatForm((prev) => ({
          ...prev,
          secondary_unit: "tonna",
          secondary_per_unit: String(tons),
          specs: `${nextDims.kg} kg / ${prev.unit || "birlik"}`,
        }));
      }
    } else if (mode === "rebar") {
      const dia = Number(nextDims.diameterMm);
      const len = Number(nextDims.lengthM || 1);
      const curUnit = (unitOverride ?? matForm.unit).trim().toLowerCase();
      if (curUnit === "tonna") {
        const mPerTon = calcRebarMetersPerTon(dia);
        if (mPerTon > 0) {
          setMatForm((prev) => ({
            ...prev,
            secondary_unit: "metr",
            secondary_per_unit: String(mPerTon),
            standard_length_m: String(len > 1 ? len : Number(prev.standard_length_m) || 12),
            specs: `d${nextDims.diameterMm} mm (${len > 1 ? len : Number(prev.standard_length_m) || 12}m xlyst)`,
          }));
        }
      } else {
        const tons = calcRebarTon(dia, len);
        if (tons > 0) {
          setMatForm((prev) => ({
            ...prev,
            secondary_unit: "tonna",
            secondary_per_unit: String(tons),
            ...(len > 1 ? { standard_length_m: String(len) } : {}),
            specs: `d${nextDims.diameterMm} mm (${len}m)`,
          }));
        }
      }
    }
  };

  const createMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    const payload = {
      ...matForm,
      category: Number(matForm.category),
      secondary_per_unit:
        matForm.secondary_unit && matForm.secondary_per_unit ? matForm.secondary_per_unit : "0.000000",
      standard_length_m: matForm.standard_length_m ? matForm.standard_length_m : "0.000",
    };
    try {
      if (editingMatId) {
        await apiClient.patch(`/warehouse/materials/${editingMatId}/`, payload);
        addToast("success", "Mahsulot xususiyatlari yangilandi!");
      } else {
        await apiClient.post("/warehouse/materials/", payload);
        addToast("success", "Yangi qurilish mahsuloti qo'shildi!");
      }
      resetMatForm();
      queryClient.invalidateQueries({ queryKey: ["materials"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const deleteMaterial = (m: Material) => {
    setConfirmTarget({
      title: "Mahsulotni o'chirish",
      message: `"${m.name}" mahsulotini o'chirishni tasdiqlaysizmi?`,
      confirmLabel: "Ha, o'chirish",
      danger: true,
      run: async () => {
        await apiClient.delete(`/warehouse/materials/${m.id}/`);
        addToast("warning", "Mahsulot o'chirildi!");
        if (editingMatId === m.id) resetMatForm();
        queryClient.invalidateQueries({ queryKey: ["materials"] });
      },
    });
  };

  const resetSupForm = () => {
    setEditingSupId(null);
    setSupForm({ name: "", phone: "", inn: "", contact_person: "", notes: "" });
    setModalMode(null);
  };

  const createSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      if (editingSupId) {
        await apiClient.patch(`/warehouse/suppliers/${editingSupId}/`, supForm);
        addToast("success", "Yetkazib beruvchi ma'lumotlari yangilandi!");
      } else {
        await apiClient.post("/warehouse/suppliers/", supForm);
        addToast("success", "Yangi yetkazib beruvchi qo'shildi!");
      }
      resetSupForm();
      queryClient.invalidateQueries({ queryKey: ["suppliers"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const deleteSupplier = (s: Supplier) => {
    setConfirmTarget({
      title: "Yetkazib beruvchini o'chirish",
      message: `"${s.name}" yetkazib beruvchisini o'chirishni tasdiqlaysizmi?`,
      confirmLabel: "Ha, o'chirish",
      danger: true,
      run: async () => {
        await apiClient.delete(`/warehouse/suppliers/${s.id}/`);
        addToast("warning", "Yetkazib beruvchi o'chirildi!");
        if (editingSupId === s.id) resetSupForm();
        queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      },
    });
  };

  const resetExpTypeForm = () => {
    setEditingExpTypeId(null);
    setExpTypeForm({ code: "", name: "", display_order: "10" });
    setModalMode(null);
  };

  const saveExpenseType = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    const payload = {
      code: expTypeForm.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
      name: expTypeForm.name.trim(),
      display_order: Number(expTypeForm.display_order) || 10,
    };
    try {
      if (editingExpTypeId) {
        await apiClient.patch(`/finance/expense-types/${editingExpTypeId}/`, {
          name: payload.name,
          display_order: payload.display_order,
        });
        addToast("success", "Xarajat turi yangilandi!");
      } else {
        await apiClient.post("/finance/expense-types/", payload);
        addToast("success", "Yangi xarajat turi qo'shildi!");
      }
      resetExpTypeForm();
      queryClient.invalidateQueries({ queryKey: ["expense-types"] });
      queryClient.invalidateQueries({ queryKey: ["project-expenses"] });
      queryClient.invalidateQueries({ queryKey: ["daily-expenses"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const deleteExpenseType = (et: ExpenseType) => {
    setConfirmTarget({
      title: "Xarajat turini o'chirish",
      message: `"${et.name}" xarajat turini o'chirishni tasdiqlaysizmi?`,
      confirmLabel: "Ha, o'chirish",
      danger: true,
      run: async () => {
        await apiClient.delete(`/finance/expense-types/${et.id}/`);
        addToast("warning", "Xarajat turi o'chirildi!");
        if (editingExpTypeId === et.id) resetExpTypeForm();
        queryClient.invalidateQueries({ queryKey: ["expense-types"] });
      },
    });
  };

  const projects = projectsData?.results ?? [];
  const users = usersData?.results ?? [];
  const suppliers = suppliersData?.results ?? [];
  const catList = categories ?? [];
  const matList = materials ?? [];
  const expTypeList = expenseTypes ?? [];
  const brigadeList = brigades ?? [];

  const resetBrigadeForm = () => {
    setEditingBrigadeId(null);
    setBrigadeForm({
      project: selectedProjectId
        ? String(selectedProjectId)
        : projects[0]
        ? String(projects[0].id)
        : "",
      name: "",
      specialty: "",
      leader_name: "",
      phone: "",
    });
    setModalMode(null);
  };

  const saveBrigade = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!brigadeForm.project) {
      setErr("Brigada uchun loyihani tanlang.");
      return;
    }
    const payload = {
      project: Number(brigadeForm.project),
      name: brigadeForm.name.trim(),
      specialty: brigadeForm.specialty.trim(),
      leader_name: brigadeForm.leader_name.trim(),
      phone: brigadeForm.phone.trim(),
    };
    try {
      if (editingBrigadeId) {
        await apiClient.patch(`/finance/brigades/${editingBrigadeId}/`, payload);
        addToast("success", "Brigada nomi va ma'lumotlari yangilandi!");
      } else {
        await apiClient.post("/finance/brigades/", payload);
        addToast("success", "Yangi brigada qo'shildi!");
      }
      resetBrigadeForm();
      queryClient.invalidateQueries();
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const deleteBrigade = (b: Brigade) => {
    setConfirmTarget({
      title: "Brigadani o'chirish",
      message: `"${b.name}" brigadasini o'chirishni tasdiqlaysizmi?`,
      confirmLabel: "Ha, o'chirish",
      danger: true,
      run: async () => {
        await apiClient.delete(`/finance/brigades/${b.id}/`);
        addToast("warning", "Brigada o'chirildi!");
        if (editingBrigadeId === b.id) resetBrigadeForm();
        queryClient.invalidateQueries();
      },
    });
  };

  const openNewForSection = () => {
    setErr("");
    if (section === "projects") {
      resetProjForm();
      setModalMode("project");
    } else if (section === "users") {
      resetUserForm();
      setModalMode("user");
    } else if (section === "suppliers") {
      resetSupForm();
      setModalMode("supplier");
    } else if (section === "materials") {
      resetMatForm();
      setModalMode("material");
    } else if (section === "brigades") {
      resetBrigadeForm();
      setModalMode("brigade");
    } else {
      resetExpTypeForm();
      setModalMode("expense-type");
    }
  };

  useInsertHotkey(openNewForSection, modalMode === null);

  return (
    <div className="space-y-4">
      <div className="surface-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <h1 className="text-[16px] font-bold text-gray-900">
          Superadmin Boshqaruvi — Loyihalar va Foydalanuvchilar
        </h1>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Boshqaruv bo'limlari">
          {(
            [
              ["projects", `Loyihalar (${projects.length})`],
              ["users", `Foydalanuvchilar (${users.length})`],
              ["suppliers", `Yetkazib beruvchilar (${suppliers.length})`],
              ["materials", `Materiallar (${matList.length})`],
              ["expense-types", `Xarajat turlari (${expTypeList.length})`],
              ["brigades", `Brigadalar (${brigadeList.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={section === key}
              onClick={() => {
                setErr("");
                setSection(key);
              }}
              className={section === key ? "excel-btn-primary" : "excel-btn-secondary"}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {err && modalMode === null && (
        <div role="alert" className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
          {err}
        </div>
      )}

      {section === "projects" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-slate-600">Tahrirlash uchun qatorni ikki marta bosing · Yangi: Insert</span>
            <button type="button" onClick={() => { setErr(""); resetProjForm(); setModalMode("project"); }} className="excel-btn-primary">
              <Plus className="w-4 h-4" />
              <span>Yangi loyiha</span>
            </button>
          </div>
          <FormaModal open={modalMode === "project"} title={editingProjId ? "Loyihani tahrirlash" : "Yangi qurilish loyihasi"} onClose={() => { setErr(""); resetProjForm(); }}>
          <form onSubmit={createProject} className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {modalAlert}
            <input
              id="admin-proj-name"
              name="proj_name"
              aria-label="Loyiha nomi"
              required
              placeholder="Loyiha nomi *"
              value={projForm.name}
              onChange={(e) => setProjForm({ ...projForm, name: e.target.value })}
              className="excel-input"
            />
            <input
              id="admin-proj-code"
              name="proj_code"
              aria-label="Loyiha kodi"
              required
              placeholder="Kod (masalan: MIRZO-14) *"
              value={projForm.code}
              onChange={(e) => setProjForm({ ...projForm, code: e.target.value })}
              className="excel-input"
            />
            <input
              id="admin-proj-address"
              name="proj_address"
              aria-label="Loyiha manzili"
              placeholder="Manzil"
              value={projForm.address}
              onChange={(e) => setProjForm({ ...projForm, address: e.target.value })}
              className="excel-input"
            />
            <NumericInput
              id="admin-proj-budget"
              name="proj_budget"
              aria-label="Byudjet limiti (UZS)"
              mode="currency"
              min={0}
              placeholder="Byudjet limiti (UZS)"
              value={projForm.budget_limit}
              onValueChange={(v) => setProjForm({ ...projForm, budget_limit: v })}
              className="excel-input text-right tabular-nums"
            />
            <NumericInput
              id="admin-proj-floors"
              name="proj_floors"
              aria-label="Qavatlar soni"
              mode="integer"
              min={1}
              placeholder="Qavatlar"
              value={projForm.floors_count}
              onValueChange={(v) => setProjForm({ ...projForm, floors_count: v })}
              className="excel-input text-right tabular-nums"
            />
            <NumericInput
              id="admin-proj-blocks"
              name="proj_blocks"
              aria-label="Bloklar soni"
              mode="integer"
              min={1}
              placeholder="Bloklar"
              value={projForm.blocks_count}
              onValueChange={(v) => setProjForm({ ...projForm, blocks_count: v })}
              className="excel-input text-right tabular-nums"
            />
            <input
              id="admin-proj-start-date"
              name="proj_start_date"
              aria-label="Boshlanish sanasi"
              type="date"
              required
              value={projForm.start_date}
              onChange={(e) => setProjForm({ ...projForm, start_date: e.target.value })}
              className="excel-input"
            />
            {editingProjId && (
              <select
                id="admin-proj-status"
                name="proj_status"
                aria-label="Loyiha holati"
                value={projForm.status}
                onChange={(e) => setProjForm({ ...projForm, status: e.target.value as ConstructionProject["status"] })}
                className="excel-input bg-white"
              >
                <option value="PLANNING">Rejalashtirish</option>
                <option value="ACTIVE">Jarayonda</option>
                <option value="PAUSED">To&apos;xtatilgan</option>
                <option value="COMPLETED">Tugallangan</option>
              </select>
            )}
            <div className={`flex items-center gap-1.5 ${editingProjId ? "md:col-span-2" : ""}`}>
              <button type="submit" className="excel-btn-primary justify-center flex-1">
                <Plus className="w-4 h-4" />
                <span>{editingProjId ? "Saqlash" : "Loyiha qo'shish"}</span>
              </button>
              {editingProjId && (
                <button type="button" onClick={resetProjForm} className="excel-btn-secondary">
                  Bekor
                </button>
              )}
            </div>
          </form>
          </FormaModal>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Kod</th>
                  <th>Loyiha nomi</th>
                  <th>Manzil</th>
                  <th className="text-right">Qavat / Blok</th>
                  <th className="text-right">Byudjet (UZS)</th>
                  <th>Holati</th>
                  <th className="text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => (
                  <tr
                    key={p.id}
                    onDoubleClick={() => {
                      setEditingProjId(p.id);
                      setProjForm({
                        name: p.name,
                        code: p.code,
                        address: p.address || "",
                        floors_count: String(p.floors_count),
                        blocks_count: String(p.blocks_count),
                        start_date: p.start_date,
                        budget_limit: String(Number(p.budget_limit || 0)),
                        status: p.status,
                      });
                      setModalMode("project");
                    }}
                    className="cursor-pointer"
                  >
                    <td className="font-mono">{p.code}</td>
                    <td className="font-semibold">{p.name}</td>
                    <td>{p.address || "-"}</td>
                    <td className="num-cell">
                      {p.floors_count} qavat / {p.blocks_count} blok
                    </td>
                    <td className="num-cell">{formatMoney(p.budget_limit)}</td>
                    <td>{p.status_display}</td>
                    <td className="text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingProjId(p.id);
                          setProjForm({
                            name: p.name,
                            code: p.code,
                            address: p.address || "",
                            floors_count: String(p.floors_count),
                            blocks_count: String(p.blocks_count),
                            start_date: p.start_date,
                            budget_limit: String(Number(p.budget_limit || 0)),
                            status: p.status,
                          });
                          setModalMode("project");
                        }}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] hover:bg-emerald-50 rounded"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Tahrirlash</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteProject(p)}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#B91C1C] hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>O&apos;chirish</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === "users" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-slate-600">Tahrirlash uchun qatorni ikki marta bosing · Yangi: Insert</span>
            <button type="button" onClick={() => { setErr(""); resetUserForm(); setModalMode("user"); }} className="excel-btn-primary">
              <Plus className="w-4 h-4" />
              <span>Yangi foydalanuvchi</span>
            </button>
          </div>
          <FormaModal open={modalMode === "user"} title={editingUserId ? "Foydalanuvchini tahrirlash" : "Yangi foydalanuvchi"} onClose={() => { setErr(""); resetUserForm(); }}>
          <form onSubmit={createUser} className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {modalAlert}
            <input
              id="admin-user-username"
              name="username"
              autoComplete="username"
              aria-label="Foydalanuvchi logini"
              required
              placeholder="Login *"
              value={userForm.username}
              onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
              className="excel-input"
            />
            <input
              id="admin-user-fullname"
              name="full_name"
              aria-label="F.I.Sh"
              required
              placeholder="F.I.Sh *"
              value={userForm.full_name}
              onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })}
              className="excel-input"
            />
            <NumericInput
              id="admin-user-phone"
              name="phone"
              aria-label="Telefon raqami"
              mode="phone"
              placeholder="+998 90 123 45 67"
              value={userForm.phone}
              onValueChange={(v) => setUserForm({ ...userForm, phone: v })}
              className="excel-input tabular-nums"
            />
            <select
              id="admin-user-role"
              name="role"
              aria-label="Foydalanuvchi roli"
              value={userForm.role}
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
              className="excel-input"
            >
              <option value="OPERATOR">Operator (Kirim-chiqim)</option>
              <option value="DIRECTOR">Boshliq (Direktor)</option>
              <option value="ACCOUNTANT">Bosh hisobchi</option>
              <option value="PROJECT_MANAGER">Prorab (Obyekt rahbari)</option>
              <option value="OBSERVER">Kuzatuvchi (Faqat ko&apos;rish)</option>
              <option value="SUPERADMIN">Superadmin</option>
            </select>
            <input
              id="admin-user-password"
              name="password"
              type="password"
              autoComplete="new-password"
              aria-label="Yangi parol"
              required={!editingUserId}
              minLength={8}
              placeholder={editingUserId ? "Yangi parol (o'zgartirish ixtiyoriy)" : "Parol (kamida 8 belgi) *"}
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="excel-input"
            />
            <div className="flex items-center gap-1.5">
              <button type="submit" className="excel-btn-primary justify-center flex-1">
                <Plus className="w-4 h-4" />
                <span>{editingUserId ? "Saqlash" : "Foydalanuvchi qo'shish"}</span>
              </button>
              {editingUserId && (
                <button type="button" onClick={resetUserForm} className="excel-btn-secondary">
                  Bekor
                </button>
              )}
            </div>
            {userForm.role === "PROJECT_MANAGER" && (
              <div className="md:col-span-2 flex flex-wrap gap-3 pt-1">
                <span className="text-[12px] font-semibold">Biriktirilgan loyihalar:</span>
                {projects.map((p) => (
                  <label key={p.id} className="inline-flex items-center gap-1 text-[12px]">
                    <input
                      id={`admin-assign-proj-${p.id}`}
                      name={`assigned_project_${p.id}`}
                      type="checkbox"
                      checked={userForm.assigned_projects.includes(p.id)}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...userForm.assigned_projects, p.id]
                          : userForm.assigned_projects.filter((id) => id !== p.id);
                        setUserForm({ ...userForm, assigned_projects: next });
                      }}
                    />
                    <span>{p.name}</span>
                  </label>
                ))}
              </div>
            )}
          </form>
          </FormaModal>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Login</th>
                  <th>F.I.Sh</th>
                  <th>Rol</th>
                  <th>Telefon</th>
                  <th>Holati</th>
                  <th className="text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr
                    key={u.id}
                    onDoubleClick={() => {
                      setEditingUserId(u.id);
                      setUserForm({
                        username: u.username,
                        full_name: u.full_name || "",
                        phone: u.phone || "",
                        role: u.role,
                        password: "",
                        is_active: u.is_active,
                        assigned_projects: u.assigned_projects ?? [],
                      });
                      setModalMode("user");
                    }}
                    className="cursor-pointer"
                  >
                    <td className="font-mono">{u.username}</td>
                    <td className="font-semibold">{u.full_name || "-"}</td>
                    <td>{roleLabel(u.role)}</td>
                    <td>{u.phone || "-"}</td>
                    <td>{u.is_active ? "Faol" : "Faol emas"}</td>
                    <td className="text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUserId(u.id);
                          setUserForm({
                            username: u.username,
                            full_name: u.full_name || "",
                            phone: u.phone || "",
                            role: u.role,
                            password: "",
                            is_active: u.is_active,
                            assigned_projects: u.assigned_projects ?? [],
                          });
                          setModalMode("user");
                        }}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] hover:bg-emerald-50 rounded"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Tahrirlash</span>
                      </button>
                      {currentUser?.id !== u.id && (
                        <button
                          type="button"
                          onClick={() => toggleUserActive(u)}
                          className={`inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold rounded ${
                            u.is_active ? "text-[#B91C1C] hover:bg-red-50" : "text-[#107C41] hover:bg-emerald-50"
                          }`}
                        >
                          <span>{u.is_active ? "O'chirish" : "Yoqish"}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === "materials" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] text-slate-600">Tahrirlash uchun qatorni ikki marta bosing · Yangi: Insert</span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => { resetCatForm(); setModalMode("category"); }} className="excel-btn-secondary">
                <Plus className="w-4 h-4" />
                <span>Yangi kategoriya</span>
              </button>
              <button type="button" onClick={() => { resetMatForm(); setModalMode("material"); }} className="excel-btn-primary">
                <Plus className="w-4 h-4" />
                <span>Yangi mahsulot</span>
              </button>
            </div>
          </div>
          <FormaModal open={modalMode === "category"} title={editingCatId ? "Kategoriyani tahrirlash" : "Yangi material kategoriyasi"} onClose={() => { setErr(""); resetCatForm(); }}>
          <form onSubmit={createCategory} className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {modalAlert}
            <input
              id="admin-cat-code"
              name="cat_code"
              aria-label="Kategoriya kodi"
              required
              disabled={Boolean(editingCatId)}
              placeholder="Kod (masalan: KABEL) *"
              value={catForm.code}
              onChange={(e) => setCatForm({ ...catForm, code: e.target.value })}
              className="excel-input disabled:bg-slate-100 disabled:text-slate-500"
            />
            <input
              id="admin-cat-name"
              name="cat_name"
              aria-label="Kategoriya nomi"
              required
              placeholder="Kategoriya nomi *"
              value={catForm.name}
              onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
              className="excel-input"
            />
            <input
              id="admin-cat-unit"
              name="cat_unit"
              aria-label="Asosiy o'lchov birligi"
              required
              placeholder="O'lchov (metr/dona/kg) *"
              value={catForm.unit_label}
              onChange={(e) => setCatForm({ ...catForm, unit_label: e.target.value })}
              className="excel-input"
            />
            <input
              id="admin-cat-sec-unit"
              name="cat_sec_unit"
              aria-label="Qo'shimcha o'lchov birligi"
              placeholder="Qo'shimcha birlik (ixtiyoriy)"
              value={catForm.secondary_unit_label}
              onChange={(e) => setCatForm({ ...catForm, secondary_unit_label: e.target.value })}
              className="excel-input"
            />
            <div className="flex items-center gap-1.5">
              <button type="submit" className="excel-btn-primary justify-center flex-1">
                <Plus className="w-4 h-4" />
                <span>{editingCatId ? "Saqlash" : "Kategoriya qo'shish"}</span>
              </button>
              {editingCatId && (
                <button type="button" onClick={resetCatForm} className="excel-btn-secondary">
                  Bekor
                </button>
              )}
            </div>
          </form>
          </FormaModal>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Kod</th>
                  <th>Kategoriya nomi</th>
                  <th>Asosiy birlik</th>
                  <th>Qo&apos;shimcha birlik</th>
                  <th className="text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {catList.map((c) => (
                  <tr
                    key={c.id}
                    onDoubleClick={() => {
                      setEditingCatId(c.id);
                      setCatForm({
                        code: c.code,
                        name: c.name,
                        unit_label: c.unit_label,
                        secondary_unit_label: c.secondary_unit_label || "",
                      });
                      setModalMode("category");
                    }}
                    className="cursor-pointer"
                  >
                    <td className="font-mono text-[12px]">{c.code}</td>
                    <td className="font-semibold">{c.name}</td>
                    <td>{c.unit_label}</td>
                    <td>{c.secondary_unit_label || "—"}</td>
                    <td className="text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCatId(c.id);
                          setCatForm({
                            code: c.code,
                            name: c.name,
                            unit_label: c.unit_label,
                            secondary_unit_label: c.secondary_unit_label || "",
                          });
                          setModalMode("category");
                        }}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] hover:bg-emerald-50 rounded"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Tahrirlash</span>
                      </button>
                      {!c.is_system && (
                        <button
                          type="button"
                          onClick={() => deleteCategory(c)}
                          className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#B91C1C] hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>O&apos;chirish</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <FormaModal open={modalMode === "material"} title={editingMatId ? "Mahsulotni tahrirlash" : "Yangi mahsulot qo'shish"} onClose={() => { setErr(""); resetMatForm(); }}>
          <form onSubmit={createMaterial} className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-end">
            {modalAlert}
            <div>
              <label htmlFor="admin-mat-category" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Kategoriya *
              </label>
              <select
                id="admin-mat-category"
                name="mat_category"
                required
                value={matForm.category}
                onChange={(e) => {
                  const cid = e.target.value;
                  const cat = catList.find((c) => String(c.id) === cid);
                  setMatForm((prev) => ({
                    ...prev,
                    category: cid,
                    ...(!editingMatId && cat
                      ? {
                          unit: cat.unit_label || prev.unit,
                          secondary_unit: cat.secondary_unit_label || "",
                        }
                      : {}),
                  }));
                  if (cat) setCalcMode(inferSmartCalcMode(cat.code, matForm.name));
                }}
                className="excel-input w-full"
              >
                <option value="">Kategoriya tanlang *</option>
                {catList.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="admin-mat-name" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Mahsulot nomi *
              </label>
              <input
                id="admin-mat-name"
                name="mat_name"
                required
                placeholder="Masalan: Sement M400 (50kg), Taxta 50x150x6000, Armatura d14"
                value={matForm.name}
                onChange={(e) => {
                  const nameVal = e.target.value;
                  setMatForm((prev) => ({ ...prev, name: nameVal }));
                  if (editingMatId) return;
                  const catCode = catList.find((c) => String(c.id) === matForm.category)?.code ?? "";
                  const nextMode = inferSmartCalcMode(catCode, nameVal);
                  setCalcMode(nextMode);
                  const hint = parseSpecsHintFromName(nameVal);
                  if (hint.dimsMm) {
                    setCalcMode("cubic");
                    applySmartCalc("cubic", {
                      ...calcDims,
                      lenMm: String(hint.dimsMm[0]),
                      widMm: String(hint.dimsMm[1]),
                      hgtMm: String(hint.dimsMm[2]),
                    });
                  } else if (hint.kg) {
                    setCalcMode("weight");
                    applySmartCalc("weight", { ...calcDims, kg: String(hint.kg) });
                  } else if (hint.diameterMm) {
                    setCalcMode("rebar");
                    applySmartCalc("rebar", {
                      ...calcDims,
                      diameterMm: String(hint.diameterMm),
                      lengthM: String(hint.lengthM ?? calcDims.lengthM ?? 1),
                    });
                  } else if (hint.lengthM) {
                    setMatForm((prev) => ({ ...prev, standard_length_m: String(hint.lengthM) }));
                  }
                }}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="admin-mat-unit" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Asosiy birlik (kirim/sarf) *
              </label>
              <input
                id="admin-mat-unit"
                name="mat_unit"
                required
                placeholder="dona / qop / metr"
                value={matForm.unit}
                onChange={(e) => setMatForm({ ...matForm, unit: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="admin-mat-sec-unit" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Avto-hisob birligi (tonna / kub)
              </label>
              <select
                id="admin-mat-sec-unit"
                name="mat_sec_unit"
                value={matForm.secondary_unit}
                onChange={(e) => setMatForm({ ...matForm, secondary_unit: e.target.value })}
                className="excel-input w-full"
              >
                <option value="">Qo&apos;shimcha hisob yo&apos;q</option>
                <option value="tonna">tonna</option>
                <option value="kub">kub (m3)</option>
                <option value="kg">kg</option>
                <option value="m2">m2</option>
                <option value="metr">metr</option>
              </select>
            </div>
            <div>
              <label htmlFor="admin-mat-factor" className="block text-[11px] font-semibold text-slate-700 mb-1">
                1 {matForm.unit || "birlik"} = ? {matForm.secondary_unit || "tonna/kub"}
              </label>
              <NumericInput
                id="admin-mat-factor"
                name="mat_factor"
                mode="factor"
                min={0}
                disabled={!matForm.secondary_unit}
                placeholder={matForm.secondary_unit ? "Masalan: 0.05" : "Avval birlik tanlang"}
                value={matForm.secondary_per_unit}
                onValueChange={(v) => setMatForm({ ...matForm, secondary_per_unit: v })}
                className="excel-input text-right tabular-nums w-full disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="admin-mat-specs" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Mahsulot xususiyatlari
              </label>
              <input
                id="admin-mat-specs"
                name="mat_specs"
                placeholder="Marka, vazn, razmer (M400 50kg, 12m)..."
                value={matForm.specs}
                onChange={(e) => setMatForm({ ...matForm, specs: e.target.value })}
                className="excel-input w-full"
              />
            </div>
            <div>
              <label htmlFor="admin-mat-std-len" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Standart uzunlik (m, xlyst/dona)
              </label>
              <NumericInput
                id="admin-mat-std-len"
                name="mat_std_len"
                mode="quantity"
                min={0}
                placeholder="Masalan: 12 (ixtiyoriy)"
                value={matForm.standard_length_m}
                onValueChange={(v) => setMatForm({ ...matForm, standard_length_m: v })}
                className="excel-input text-right tabular-nums w-full"
              />
            </div>
            <div>
              <label htmlFor="admin-mat-min-alert" className="block text-[11px] font-semibold text-slate-700 mb-1">
                Min. qoldiq chegarasi
              </label>
              <NumericInput
                id="admin-mat-min-alert"
                name="mat_min_alert"
                mode="quantity"
                min={0}
                placeholder="0"
                value={matForm.min_stock_alert}
                onValueChange={(v) => setMatForm({ ...matForm, min_stock_alert: v })}
                className="excel-input text-right tabular-nums w-full"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <button type="submit" className="excel-btn-primary justify-center flex-1">
                <Plus className="w-4 h-4" />
                <span>{editingMatId ? "Saqlash" : "Mahsulot qo'shish"}</span>
              </button>
              {editingMatId && (
                <button type="button" onClick={resetMatForm} className="excel-btn-secondary">
                  Bekor
                </button>
              )}
            </div>

            {/* Aqlli kub/tonna hisoblagich */}
            <div className="md:col-span-2 mt-1 rounded-[5px] border border-[#CBD5E1] bg-[#F8FAFC] p-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#107C41]">
                  <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Aqlli hisoblagich:</span>
                </span>
                <div className="inline-flex rounded border border-[#CBD5E1] bg-white p-0.5 text-[11px]" role="radiogroup" aria-label="Hisoblash turi">
                  {(
                    [
                      ["cubic", "O'lcham → Kub (m³)"],
                      ["weight", "Vazn (kg) → Tonna"],
                      ["rebar", "Armatura (d mm) → Tonna"],
                    ] as [SmartCalcMode, string][]
                  ).map(([mKey, mLabel]) => (
                    <button
                      key={mKey}
                      type="button"
                      role="radio"
                      aria-checked={calcMode === mKey}
                      onClick={() => setCalcMode(mKey)}
                      className={`min-h-[26px] px-2.5 py-1 rounded font-semibold ${
                        calcMode === mKey ? "bg-[#107C41] text-white" : "text-slate-700"
                      }`}
                    >
                      {mLabel}
                    </button>
                  ))}
                </div>
              </div>

              {calcMode === "cubic" && (
                <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                  <input
                    id="admin-calc-len"
                    name="calc_len_mm"
                    aria-label="Uzunligi mm"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Uzunlik (mm)"
                    value={calcDims.lenMm}
                    onChange={(e) => applySmartCalc("cubic", { ...calcDims, lenMm: e.target.value })}
                    className="excel-input py-1 w-[105px] text-right"
                  />
                  <span>×</span>
                  <input
                    id="admin-calc-wid"
                    name="calc_wid_mm"
                    aria-label="Eni mm"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Eni (mm)"
                    value={calcDims.widMm}
                    onChange={(e) => applySmartCalc("cubic", { ...calcDims, widMm: e.target.value })}
                    className="excel-input py-1 w-[95px] text-right"
                  />
                  <span>×</span>
                  <input
                    id="admin-calc-hgt"
                    name="calc_hgt_mm"
                    aria-label="Balandligi mm"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Balandlik (mm)"
                    value={calcDims.hgtMm}
                    onChange={(e) => applySmartCalc("cubic", { ...calcDims, hgtMm: e.target.value })}
                    className="excel-input py-1 w-[105px] text-right"
                  />
                  <span className="font-semibold text-[#107C41] tabular-nums ml-1">
                    = {calcCubicFromDimsMm(Number(calcDims.lenMm), Number(calcDims.widMm), Number(calcDims.hgtMm))} kub
                  </span>
                </div>
              )}

              {calcMode === "weight" && (
                <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                  <span className="text-slate-600">1 {matForm.unit || "birlik"} vazni:</span>
                  <input
                    id="admin-calc-kg"
                    name="calc_kg"
                    aria-label="1 birlik vazni kg"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Masalan: 50"
                    value={calcDims.kg}
                    onChange={(e) => applySmartCalc("weight", { ...calcDims, kg: e.target.value })}
                    className="excel-input py-1 w-[110px] text-right"
                  />
                  <span>kg</span>
                  <span className="font-semibold text-[#107C41] tabular-nums ml-1">
                    = {calcTonFromKg(Number(calcDims.kg))} tonna
                  </span>
                </div>
              )}

              {calcMode === "rebar" && (
                <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                  <span className="text-slate-600">Diametr d:</span>
                  <input
                    id="admin-calc-diam"
                    name="calc_diameter_mm"
                    aria-label="Armatura diametri mm"
                    type="number"
                    min="0"
                    step="any"
                    placeholder="14"
                    value={calcDims.diameterMm}
                    onChange={(e) => applySmartCalc("rebar", { ...calcDims, diameterMm: e.target.value })}
                    className="excel-input py-1 w-[75px] text-right"
                  />
                  <span>mm ×</span>
                  <input
                    id="admin-calc-rebar-len"
                    name="calc_rebar_len_m"
                    aria-label="Uzunligi metr"
                    type="number"
                    min="0.1"
                    step="any"
                    placeholder="1"
                    value={calcDims.lengthM}
                    onChange={(e) => applySmartCalc("rebar", { ...calcDims, lengthM: e.target.value })}
                    className="excel-input py-1 w-[75px] text-right"
                  />
                  <span>m</span>
                  <span className="font-semibold text-[#107C41] tabular-nums ml-1">
                    = {calcRebarTon(Number(calcDims.diameterMm), Number(calcDims.lengthM || 1))} tonna
                  </span>
                </div>
              )}
            </div>
          </form>
          </FormaModal>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Kategoriya</th>
                  <th>Mahsulot nomi</th>
                  <th>Xususiyatlari</th>
                  <th>Birlik va Avto-hisob</th>
                  <th className="text-right">Min. qoldiq</th>
                  <th className="text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {matList.map((m) => (
                  <tr
                    key={m.id}
                    onDoubleClick={() => {
                      setEditingMatId(m.id);
                      setMatForm({
                        category: String(m.category),
                        name: m.name,
                        unit: m.unit,
                        secondary_unit: m.secondary_unit,
                        secondary_per_unit: Number(m.secondary_per_unit) > 0 ? String(Number(m.secondary_per_unit)) : "",
                        specs: m.specs || "",
                        standard_length_m: Number(m.standard_length_m) > 0 ? String(Number(m.standard_length_m)) : "",
                        min_stock_alert: m.min_stock_alert,
                      });
                      setModalMode("material");
                    }}
                    className="cursor-pointer"
                  >
                    <td className="font-medium">{m.category_name}</td>
                    <td className="font-semibold">{m.name}</td>
                    <td className="text-[12px] text-slate-700">{m.specs || "—"}</td>
                    <td className="text-[12px]">
                      <span className="font-medium">{m.unit}</span>
                      {m.secondary_unit && Number(m.secondary_per_unit) > 0 ? (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 text-[#107C41] text-[11px] font-semibold tabular-nums">
                          1 {m.unit} = {Number(m.secondary_per_unit)} {m.secondary_unit}
                        </span>
                      ) : m.secondary_unit ? (
                        <span className="text-slate-500"> / {m.secondary_unit}</span>
                      ) : null}
                      {Number(m.standard_length_m) > 0 && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium tabular-nums">
                          {Number(m.standard_length_m)}m dona
                        </span>
                      )}
                    </td>
                    <td className="num-cell">{m.min_stock_alert}</td>
                    <td className="text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMatId(m.id);
                          setMatForm({
                            category: String(m.category),
                            name: m.name,
                            unit: m.unit,
                            secondary_unit: m.secondary_unit,
                            secondary_per_unit: Number(m.secondary_per_unit) > 0 ? String(Number(m.secondary_per_unit)) : "",
                            specs: m.specs || "",
                            standard_length_m: Number(m.standard_length_m) > 0 ? String(Number(m.standard_length_m)) : "",
                            min_stock_alert: m.min_stock_alert,
                          });
                          setModalMode("material");
                        }}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] hover:bg-emerald-50 rounded"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Tahrirlash</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMaterial(m)}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#B91C1C] hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>O&apos;chirish</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === "suppliers" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-slate-600">Tahrirlash uchun qatorni ikki marta bosing · Yangi: Insert</span>
            <button type="button" onClick={() => { setErr(""); resetSupForm(); setModalMode("supplier"); }} className="excel-btn-primary">
              <Plus className="w-4 h-4" />
              <span>Yangi yetkazib beruvchi</span>
            </button>
          </div>
          <FormaModal open={modalMode === "supplier"} title={editingSupId ? "Yetkazib beruvchini tahrirlash" : "Yangi yetkazib beruvchi"} onClose={() => { setErr(""); resetSupForm(); }}>
          <form onSubmit={createSupplier} className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {modalAlert}
            <input
              id="admin-sup-name"
              name="sup_name"
              aria-label="Yetkazib beruvchi nomi"
              required
              placeholder="Tashkilot / Yetkazib beruvchi nomi *"
              value={supForm.name}
              onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
              className="excel-input"
            />
            <NumericInput
              id="admin-sup-phone"
              name="sup_phone"
              aria-label="Telefon raqami"
              mode="phone"
              placeholder="+998 90 123 45 67"
              value={supForm.phone}
              onValueChange={(v) => setSupForm({ ...supForm, phone: v })}
              className="excel-input tabular-nums"
            />
            <input
              id="admin-sup-inn"
              name="sup_inn"
              aria-label="STIR (INN)"
              placeholder="STIR / INN"
              value={supForm.inn}
              onChange={(e) => setSupForm({ ...supForm, inn: e.target.value })}
              className="excel-input tabular-nums"
            />
            <input
              id="admin-sup-contact"
              name="sup_contact"
              aria-label="Mas'ul shaxs"
              placeholder="Mas'ul shaxs"
              value={supForm.contact_person}
              onChange={(e) => setSupForm({ ...supForm, contact_person: e.target.value })}
              className="excel-input"
            />
            <div className="flex items-center gap-1.5">
              <button type="submit" className="excel-btn-primary justify-center flex-1">
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>{editingSupId ? "Saqlash" : "Qo'shish"}</span>
              </button>
              {editingSupId && (
                <button type="button" onClick={resetSupForm} className="excel-btn-secondary">
                  Bekor
                </button>
              )}
            </div>
          </form>
          </FormaModal>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Nomi</th>
                  <th>Telefon</th>
                  <th>STIR / INN</th>
                  <th>Mas&apos;ul shaxs</th>
                  <th className="text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-5 text-slate-500">
                      Hozircha yetkazib beruvchilar kiritilmagan.
                    </td>
                  </tr>
                ) : (
                  suppliers.map((s) => (
                    <tr
                      key={s.id}
                      onDoubleClick={() => {
                        setEditingSupId(s.id);
                        setSupForm({
                          name: s.name,
                          phone: s.phone || "",
                          inn: s.inn || "",
                          contact_person: s.contact_person || "",
                          notes: s.notes || "",
                        });
                        setModalMode("supplier");
                      }}
                      className="cursor-pointer"
                    >
                      <td className="font-semibold">{s.name}</td>
                      <td className="tabular-nums">{s.phone || "-"}</td>
                      <td className="tabular-nums">{s.inn || "-"}</td>
                      <td>{s.contact_person || "-"}</td>
                      <td className="text-right whitespace-nowrap space-x-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSupId(s.id);
                            setSupForm({
                              name: s.name,
                              phone: s.phone || "",
                              inn: s.inn || "",
                              contact_person: s.contact_person || "",
                              notes: s.notes || "",
                            });
                            setModalMode("supplier");
                          }}
                          className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] hover:bg-emerald-50 rounded"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" />
                          <span>Tahrirlash</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteSupplier(s)}
                          className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#B91C1C] hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>O&apos;chirish</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === "expense-types" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-slate-600">Tahrirlash uchun qatorni ikki marta bosing · Yangi: Insert</span>
            <button type="button" onClick={() => { resetExpTypeForm(); setModalMode("expense-type"); }} className="excel-btn-primary">
              <Plus className="w-4 h-4" />
              <span>Yangi xarajat turi</span>
            </button>
          </div>
          <FormaModal open={modalMode === "expense-type"} title={editingExpTypeId ? "Xarajat turini tahrirlash" : "Yangi xarajat turi"} onClose={() => { setErr(""); resetExpTypeForm(); }}>
          <form onSubmit={saveExpenseType} className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {modalAlert}
            <input
              id="admin-exptype-code"
              name="exptype_code"
              aria-label="Xarajat turi kodi"
              required
              disabled={Boolean(editingExpTypeId)}
              placeholder="Kod (masalan: YOQILGI) *"
              value={expTypeForm.code}
              onChange={(e) => setExpTypeForm({ ...expTypeForm, code: e.target.value })}
              className="excel-input disabled:bg-slate-100 disabled:text-slate-500"
            />
            <input
              id="admin-exptype-name"
              name="exptype_name"
              aria-label="Xarajat turi nomi"
              required
              placeholder="Nomi (masalan: Yoqilg'i / Benzin) *"
              value={expTypeForm.name}
              onChange={(e) => setExpTypeForm({ ...expTypeForm, name: e.target.value })}
              className="excel-input"
            />
            <NumericInput
              id="admin-exptype-order"
              name="exptype_order"
              aria-label="Tartib raqami"
              mode="integer"
              min={1}
              placeholder="Tartib (1, 2...)"
              value={expTypeForm.display_order}
              onValueChange={(v) => setExpTypeForm({ ...expTypeForm, display_order: v })}
              className="excel-input text-right tabular-nums"
            />
            <div className="flex items-center gap-1.5">
              <button type="submit" className="excel-btn-primary justify-center flex-1">
                <Plus className="w-4 h-4" />
                <span>{editingExpTypeId ? "Saqlash" : "Xarajat turi qo'shish"}</span>
              </button>
              {editingExpTypeId && (
                <button type="button" onClick={resetExpTypeForm} className="excel-btn-secondary">
                  Bekor
                </button>
              )}
            </div>
          </form>
          </FormaModal>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Kod</th>
                  <th>Xarajat turi nomi</th>
                  <th className="text-right">Tartib</th>
                  <th>Holat</th>
                  <th className="text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {expTypeList.map((et) => (
                  <tr
                    key={et.id}
                    onDoubleClick={() => {
                      setEditingExpTypeId(et.id);
                      setExpTypeForm({
                        code: et.code,
                        name: et.name,
                        display_order: String(et.display_order),
                      });
                      setModalMode("expense-type");
                    }}
                    className="cursor-pointer"
                  >
                    <td className="font-mono">{et.code}</td>
                    <td className="font-semibold">{et.name}</td>
                    <td className="num-cell">{et.display_order}</td>
                    <td>{et.is_system ? "Asosiy" : "Qo'shimcha"}</td>
                    <td className="text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingExpTypeId(et.id);
                          setExpTypeForm({
                            code: et.code,
                            name: et.name,
                            display_order: String(et.display_order),
                          });
                          setModalMode("expense-type");
                        }}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] hover:bg-emerald-50 rounded"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Tahrirlash</span>
                      </button>
                      {!et.is_system && (
                        <button
                          type="button"
                          onClick={() => deleteExpenseType(et)}
                          className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#B91C1C] hover:bg-red-50 rounded"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                          <span>O&apos;chirish</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === "brigades" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-slate-600">Nomini o&apos;zgartirish uchun ikki marta bosing · Yangi: Insert</span>
            <button
              type="button"
              onClick={() => {
                resetBrigadeForm();
                setModalMode("brigade");
              }}
              className="excel-btn-primary"
            >
              <Plus className="w-4 h-4" />
              <span>Yangi brigada</span>
            </button>
          </div>
          <FormaModal
            open={modalMode === "brigade"}
            title={editingBrigadeId ? "Brigadani tahrirlash (Nomini o'zgartirish)" : "Yangi ustalar brigadasi"}
            onClose={() => { setErr(""); resetBrigadeForm(); }}
          >
            <form onSubmit={saveBrigade} className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {modalAlert}
              <div className="md:col-span-2">
                <label htmlFor="admin-brigade-project" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Loyiha *
                </label>
                <select
                  id="admin-brigade-project"
                  name="brigade_project"
                  required
                  value={brigadeForm.project}
                  onChange={(e) => setBrigadeForm({ ...brigadeForm, project: e.target.value })}
                  className="excel-input bg-white w-full"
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
                <label htmlFor="admin-brigade-name" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Brigada nomi *
                </label>
                <input
                  id="admin-brigade-name"
                  name="brigade_name"
                  required
                  placeholder="Brigada nomi *"
                  value={brigadeForm.name}
                  onChange={(e) => setBrigadeForm({ ...brigadeForm, name: e.target.value })}
                  className="excel-input w-full"
                />
              </div>
              <div>
                <label htmlFor="admin-brigade-spec" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Yo&apos;nalishi
                </label>
                <input
                  id="admin-brigade-spec"
                  name="brigade_specialty"
                  placeholder="Yo'nalishi (Suvoq, G'isht...)"
                  value={brigadeForm.specialty}
                  onChange={(e) => setBrigadeForm({ ...brigadeForm, specialty: e.target.value })}
                  className="excel-input w-full"
                />
              </div>
              <div>
                <label htmlFor="admin-brigade-leader" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Brigadir F.I.Sh
                </label>
                <input
                  id="admin-brigade-leader"
                  name="brigade_leader"
                  placeholder="Brigadir F.I.Sh"
                  value={brigadeForm.leader_name}
                  onChange={(e) => setBrigadeForm({ ...brigadeForm, leader_name: e.target.value })}
                  className="excel-input w-full"
                />
              </div>
              <div>
                <label htmlFor="admin-brigade-phone" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Telefon
                </label>
                <NumericInput
                  id="admin-brigade-phone"
                  name="brigade_phone"
                  mode="phone"
                  placeholder="+998 90 123 45 67"
                  value={brigadeForm.phone}
                  onValueChange={(v) => setBrigadeForm({ ...brigadeForm, phone: v })}
                  className="excel-input w-full"
                />
              </div>
              <div className="md:col-span-2 flex justify-end gap-2 pt-2 border-t border-[#E2E8F0]">
                <button type="button" onClick={() => { setErr(""); resetBrigadeForm(); }} className="excel-btn-secondary">
                  Bekor
                </button>
                <button type="submit" className="excel-btn-primary">
                  {editingBrigadeId ? "Saqlash" : "Qo'shish"}
                </button>
              </div>
            </form>
          </FormaModal>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th className="w-10 text-center">№</th>
                  <th>Brigada nomi</th>
                  <th>Loyiha</th>
                  <th>Yo&apos;nalishi</th>
                  <th>Brigadir</th>
                  <th>Telefon</th>
                  <th className="text-right">Amal</th>
                </tr>
              </thead>
              <tbody>
                {brigadeList.map((b, idx) => (
                  <tr
                    key={b.id}
                    onDoubleClick={() => {
                      setEditingBrigadeId(b.id);
                      setBrigadeForm({
                        project: b.project ? String(b.project) : "",
                        name: b.name,
                        specialty: b.specialty || "",
                        leader_name: b.leader_name || "",
                        phone: b.phone || "",
                      });
                      setModalMode("brigade");
                    }}
                    className="cursor-pointer"
                  >
                    <td className="excel-row-num">{idx + 1}</td>
                    <td className="font-semibold">{b.name}</td>
                    <td className="text-slate-600">{b.project_name || "Umumiy"}</td>
                    <td>{b.specialty || "-"}</td>
                    <td>{b.leader_name || "-"}</td>
                    <td className="tabular-nums">{b.phone || "-"}</td>
                    <td className="text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBrigadeId(b.id);
                          setBrigadeForm({
                            project: b.project ? String(b.project) : "",
                            name: b.name,
                            specialty: b.specialty || "",
                            leader_name: b.leader_name || "",
                            phone: b.phone || "",
                          });
                          setModalMode("brigade");
                        }}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#107C41] hover:bg-emerald-50 rounded"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                        <span>Tahrirlash</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteBrigade(b)}
                        className="inline-flex items-center gap-1 min-h-[26px] px-2 py-0.5 text-[11.5px] font-semibold text-[#B91C1C] hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>O&apos;chirish</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(confirmTarget)}
        title={confirmTarget?.title ?? ""}
        message={confirmTarget?.message ?? ""}
        confirmLabel={confirmTarget?.confirmLabel ?? "Tasdiqlash"}
        danger={confirmTarget?.danger ?? true}
        loading={confirmBusy}
        onClose={() => {
          if (!confirmBusy) setConfirmTarget(null);
        }}
        onConfirm={async () => {
          if (!confirmTarget || confirmBusy) return;
          setConfirmBusy(true);
          setErr("");
          try {
            await confirmTarget.run();
            setConfirmTarget(null);
          } catch (error) {
            setErr(extractErrorMessage(error));
            setConfirmTarget(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </div>
  );
}
