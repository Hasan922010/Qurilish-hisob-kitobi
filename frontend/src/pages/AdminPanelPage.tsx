import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { useUIStore } from "../store/useUIStore";
import { formatMoney, roleLabel, todayISO } from "../utils/format";
import type { ConstructionProject, Paginated, User, UserRole } from "../types";

export function AdminPanelPage() {
  const queryClient = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  const [section, setSection] = useState<"projects" | "users">("projects");
  const [err, setErr] = useState("");

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/")).data,
  });
  const { data: usersData } = useQuery<Paginated<User>>({
    queryKey: ["admin-users"],
    queryFn: async () => (await apiClient.get("/auth/users/")).data,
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

  const projects = projectsData?.results ?? [];
  const users = usersData?.results ?? [];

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
        </div>
      </div>

      {err && (
        <div className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
          {err}
        </div>
      )}

      {section === "projects" ? (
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
            <input
              id="admin-proj-budget"
              name="proj_budget"
              aria-label="Byudjet limiti (UZS)"
              type="number"
              placeholder="Byudjet limiti (UZS)"
              value={projForm.budget_limit}
              onChange={(e) => setProjForm({ ...projForm, budget_limit: e.target.value })}
              className="excel-input text-right tabular-nums"
            />
            <input
              id="admin-proj-floors"
              name="proj_floors"
              aria-label="Qavatlar soni"
              type="number"
              placeholder="Qavatlar"
              value={projForm.floors_count}
              onChange={(e) => setProjForm({ ...projForm, floors_count: e.target.value })}
              className="excel-input"
            />
            <input
              id="admin-proj-blocks"
              name="proj_blocks"
              aria-label="Bloklar soni"
              type="number"
              placeholder="Bloklar"
              value={projForm.blocks_count}
              onChange={(e) => setProjForm({ ...projForm, blocks_count: e.target.value })}
              className="excel-input"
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
      ) : (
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
            <input
              id="admin-user-phone"
              name="phone"
              aria-label="Telefon raqami"
              placeholder="Telefon"
              value={userForm.phone}
              onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
              className="excel-input"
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
              placeholder="Parol (kamida 6 belgi) *"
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
    </div>
  );
}
