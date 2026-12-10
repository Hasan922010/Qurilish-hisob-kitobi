import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { NumericInput } from "../components/NumericInput";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, roleLabel, todayISO } from "../utils/format";
import type {
  ConstructionProject,
  Material,
  MaterialCategory,
  Paginated,
  Supplier,
  User,
  UserRole,
} from "../types";

export function AdminPanelPage() {
  const queryClient = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  const [section, setSection] = useState<"projects" | "users" | "suppliers" | "materials">("projects");
  const [err, setErr] = useState("");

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

  const [projForm, setProjForm] = useState({
    name: "",
    code: "",
    address: "",
    floors_count: "12",
    blocks_count: "2",
    start_date: todayISO(),
    budget_limit: "0",
  });

  const [userForm, setUserForm] = useState({
    username: "",
    full_name: "",
    phone: "",
    role: "OPERATOR" as UserRole,
    password: "",
    assigned_projects: [] as number[],
  });

  const [catForm, setCatForm] = useState({
    code: "",
    name: "",
    unit_label: "dona",
    secondary_unit_label: "",
  });

  const [matForm, setMatForm] = useState({
    category: "",
    name: "",
    unit: "dona",
    secondary_unit: "",
    min_stock_alert: "0",
  });

  const [supForm, setSupForm] = useState({
    name: "",
    phone: "",
    inn: "",
    contact_person: "",
    notes: "",
  });

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await apiClient.post("/projects/", {
        ...projForm,
        floors_count: Number(projForm.floors_count),
        blocks_count: Number(projForm.blocks_count),
      });
      addToast("success", "Yangi qurilish loyihasi qo'shildi!");
      setProjForm({
        name: "",
        code: "",
        address: "",
        floors_count: "12",
        blocks_count: "2",
        start_date: todayISO(),
        budget_limit: "0",
      });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await apiClient.post("/auth/users/", userForm);
      addToast("success", "Yangi foydalanuvchi yaratildi!");
      setUserForm({
        username: "",
        full_name: "",
        phone: "",
        role: "OPERATOR",
        password: "",
        assigned_projects: [],
      });
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const createCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await apiClient.post("/warehouse/categories/", {
        ...catForm,
        code: catForm.code.trim().toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
        is_system: false,
      });
      addToast("success", "Yangi material kategoriyasi qo'shildi!");
      setCatForm({ code: "", name: "", unit_label: "dona", secondary_unit_label: "" });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const createMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await apiClient.post("/warehouse/materials/", {
        ...matForm,
        category: Number(matForm.category),
      });
      addToast("success", "Yangi qurilish mahsuloti qo'shildi!");
      setMatForm({ category: "", name: "", unit: "dona", secondary_unit: "", min_stock_alert: "0" });
      queryClient.invalidateQueries({ queryKey: ["materials"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const createSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      await apiClient.post("/warehouse/suppliers/", supForm);
      addToast("success", "Yangi yetkazib beruvchi qo'shildi!");
      setSupForm({ name: "", phone: "", inn: "", contact_person: "", notes: "" });
      queryClient.invalidateQueries({ queryKey: ["suppliers"] });
    } catch (error) {
      setErr(extractErrorMessage(error));
    }
  };

  const projects = projectsData?.results ?? [];
  const users = usersData?.results ?? [];
  const suppliers = suppliersData?.results ?? [];
  const catList = categories ?? [];
  const matList = materials ?? [];

  return (
    <div className="space-y-4">
      <div className="border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2 flex items-center justify-between">
        <h1 className="text-[16px] font-bold text-gray-900">
          Superadmin Boshqaruvi — Loyihalar va Foydalanuvchilar
        </h1>
        <div className="flex gap-1.5" role="tablist" aria-label="Boshqaruv bo'limlari">
          <button
            type="button"
            role="tab"
            aria-selected={section === "projects"}
            onClick={() => setSection("projects")}
            className={section === "projects" ? "excel-btn-primary" : "excel-btn-secondary"}
          >
            Loyihalar ({projects.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === "users"}
            onClick={() => setSection("users")}
            className={section === "users" ? "excel-btn-primary" : "excel-btn-secondary"}
          >
            Foydalanuvchilar ({users.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === "suppliers"}
            onClick={() => setSection("suppliers")}
            className={section === "suppliers" ? "excel-btn-primary" : "excel-btn-secondary"}
          >
            Yetkazib beruvchilar ({suppliers.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === "materials"}
            onClick={() => setSection("materials")}
            className={section === "materials" ? "excel-btn-primary" : "excel-btn-secondary"}
          >
            Materiallar ({matList.length})
          </button>
        </div>
      </div>

      {err && (
        <div className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
          {err}
        </div>
      )}

      {section === "projects" && (
        <div className="space-y-3">
          <form onSubmit={createProject} className="border border-[#D1D5DB] bg-white p-3 grid grid-cols-1 md:grid-cols-4 gap-2.5">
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
            <button type="submit" className="excel-btn-primary justify-center">
              <Plus className="w-4 h-4" />
              <span>Loyiha qo&apos;shish</span>
            </button>
          </form>

          <table className="excel-table">
            <thead>
              <tr>
                <th>Kod</th>
                <th>Loyiha nomi</th>
                <th>Manzil</th>
                <th className="text-right">Qavat / Blok</th>
                <th className="text-right">Byudjet (UZS)</th>
                <th>Holati</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => (
                <tr key={p.id}>
                  <td className="font-mono">{p.code}</td>
                  <td className="font-semibold">{p.name}</td>
                  <td>{p.address || "-"}</td>
                  <td className="num-cell">
                    {p.floors_count} qavat / {p.blocks_count} blok
                  </td>
                  <td className="num-cell">{formatMoney(p.budget_limit)}</td>
                  <td>{p.status_display}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {section === "users" && (
        <div className="space-y-3">
          <form onSubmit={createUser} className="border border-[#D1D5DB] bg-white p-3 grid grid-cols-1 md:grid-cols-3 gap-2.5">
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
              <option value="SUPERADMIN">Superadmin</option>
            </select>
            <input
              id="admin-user-password"
              name="password"
              type="password"
              autoComplete="new-password"
              aria-label="Yangi parol"
              required
              minLength={6}
              placeholder="Parol (kamida 8 belgi) *"
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="excel-input"
            />
            <button type="submit" className="excel-btn-primary justify-center">
              <Plus className="w-4 h-4" />
              <span>Foydalanuvchi qo&apos;shish</span>
            </button>
            {userForm.role === "PROJECT_MANAGER" && (
              <div className="md:col-span-3 flex flex-wrap gap-3 pt-1">
                <span className="text-[12px] font-semibold">Biriktirilgan loyihalar:</span>
                {projects.map((p) => (
                  <label key={p.id} className="inline-flex items-center gap-1 text-[12px]">
                    <input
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

          <table className="excel-table">
            <thead>
              <tr>
                <th>Login</th>
                <th>F.I.Sh</th>
                <th>Rol</th>
                <th>Telefon</th>
                <th>Holati</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="font-mono">{u.username}</td>
                  <td className="font-semibold">{u.full_name || "-"}</td>
                  <td>{roleLabel(u.role)}</td>
                  <td>{u.phone || "-"}</td>
                  <td>{u.is_active ? "Faol" : "Faol emas"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {section === "materials" && (
        <div className="space-y-3">
          <form onSubmit={createCategory} className="border border-[#D1D5DB] bg-white p-3 grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <input
              id="admin-cat-code"
              name="cat_code"
              aria-label="Kategoriya kodi"
              required
              placeholder="Kod (masalan: KABEL) *"
              value={catForm.code}
              onChange={(e) => setCatForm({ ...catForm, code: e.target.value })}
              className="excel-input"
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
            <button type="submit" className="excel-btn-primary justify-center">
              <Plus className="w-4 h-4" />
              <span>Kategoriya qo&apos;shish</span>
            </button>
          </form>

          <form onSubmit={createMaterial} className="border border-[#D1D5DB] bg-white p-3 grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <select
              id="admin-mat-category"
              name="mat_category"
              aria-label="Material kategoriyasi"
              required
              value={matForm.category}
              onChange={(e) => setMatForm({ ...matForm, category: e.target.value })}
              className="excel-input"
            >
              <option value="">Kategoriya tanlang *</option>
              {catList.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <input
              id="admin-mat-name"
              name="mat_name"
              aria-label="Material nomi"
              required
              placeholder="Mahsulot nomi *"
              value={matForm.name}
              onChange={(e) => setMatForm({ ...matForm, name: e.target.value })}
              className="excel-input"
            />
            <input
              id="admin-mat-unit"
              name="mat_unit"
              aria-label="Birlik"
              required
              placeholder="Birlik (dona/kub/tonna) *"
              value={matForm.unit}
              onChange={(e) => setMatForm({ ...matForm, unit: e.target.value })}
              className="excel-input"
            />
            <NumericInput
              id="admin-mat-min-alert"
              name="mat_min_alert"
              aria-label="Minimal qoldiq chegarasi"
              mode="quantity"
              min={0}
              placeholder="Min qoldiq ogohlantirish"
              value={matForm.min_stock_alert}
              onValueChange={(v) => setMatForm({ ...matForm, min_stock_alert: v })}
              className="excel-input text-right tabular-nums"
            />
            <button type="submit" className="excel-btn-primary justify-center">
              <Plus className="w-4 h-4" />
              <span>Mahsulot qo&apos;shish</span>
            </button>
          </form>

          <table className="excel-table">
            <thead>
              <tr>
                <th>Kategoriya</th>
                <th>Mahsulot nomi</th>
                <th>Birlik</th>
                <th className="text-right">Min. qoldiq chegarasi</th>
              </tr>
            </thead>
            <tbody>
              {matList.map((m) => (
                <tr key={m.id}>
                  <td className="font-medium">{m.category_name}</td>
                  <td className="font-semibold">{m.name}</td>
                  <td>{m.unit}{m.secondary_unit ? ` / ${m.secondary_unit}` : ""}</td>
                  <td className="num-cell">{m.min_stock_alert}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {section === "suppliers" && (
        <div className="space-y-3">
          <form onSubmit={createSupplier} className="surface-card p-3 grid grid-cols-1 md:grid-cols-5 gap-2.5">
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
            <button type="submit" className="excel-btn-primary justify-center">
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Qo&apos;shish</span>
            </button>
          </form>

          <div className="surface-card overflow-x-auto">
            <table className="excel-table">
              <thead>
                <tr>
                  <th>Nomi</th>
                  <th>Telefon</th>
                  <th>STIR / INN</th>
                  <th>Mas&apos;ul shaxs</th>
                </tr>
              </thead>
              <tbody>
                {suppliers.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-5 text-slate-500">
                      Hozircha yetkazib beruvchilar kiritilmagan.
                    </td>
                  </tr>
                ) : (
                  suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="font-semibold">{s.name}</td>
                      <td className="tabular-nums">{s.phone || "-"}</td>
                      <td className="tabular-nums">{s.inn || "-"}</td>
                      <td>{s.contact_person || "-"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
