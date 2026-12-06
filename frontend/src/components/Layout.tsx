import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BarChart3,
  Building2,
  CalendarDays,
  FileSpreadsheet,
  LayoutGrid,
  LogOut,
  Menu,
  PlusSquare,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { useRealtimeDashboard } from "../hooks/useRealtimeDashboard";
import { roleLabel } from "../utils/format";
import { ToastStack } from "./ToastStack";
import type { ConstructionProject, Paginated } from "../types";

const SHEET_TABS = [
  { to: "/", label: "Asosiy panel", icon: LayoutGrid, exact: true },
  { to: "/materials/BETON", label: "Biton" },
  { to: "/materials/TEMIR", label: "Temir" },
  { to: "/materials/PLITA", label: "Plita" },
  { to: "/materials/GISHT", label: "G'isht" },
  { to: "/materials/SEMENT", label: "Sment" },
  { to: "/materials/QUM", label: "Qum" },
  { to: "/materials/TAXTA", label: "Taxta" },
  { to: "/materials/APALAFKA", label: "Apalafka" },
  { to: "/materials/QOSHIMCHA_MAT", label: "Qo'shimcha" },
  { to: "/materials/QURILISH_MAX", label: "Qurilish mahsulotlari" },
  { to: "/monthly-charts", label: "Oylik grafik", icon: BarChart3 },
  { to: "/daily-expenses", label: "Kunlik xarajat", icon: CalendarDays },
];

export function Layout() {
  useRealtimeDashboard();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useUIStore((s) => s.setSelectedProjectId);
  const wsConnected = useUIStore((s) => s.wsConnected);

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/")).data,
  });

  const projects = projectsData?.results ?? [];
  const canWrite = user?.role === "SUPERADMIN" || user?.role === "OPERATOR";
  const isSuperAdmin = user?.role === "SUPERADMIN";

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout/");
    } catch {
      // Clear local session even if network fails
    }
    logout();
    navigate("/login");
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#D1D5DB] w-60 select-none">
      {/* Brand header */}
      <div className="px-3 py-2.5 bg-[#107C41] text-white flex items-center justify-between border-b border-[#0B5C2F]">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 shrink-0" />
          <div className="leading-tight">
            <div className="font-bold text-[14px] tracking-tight">BinoHisob ERP</div>
            <div className="text-[11px] text-white">Qurilish moliyaviy nazorati</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden text-white"
          aria-label="Menyuni yopish"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Project Filter Dropdown */}
      <div className="p-2 bg-[#F3F4F6] border-b border-[#D1D5DB]">
        <label htmlFor="sidebar-project-filter" className="block text-[11px] font-semibold text-gray-600 mb-1">
          Loyiha (Obyekt) filtri:
        </label>
        <select
          id="sidebar-project-filter"
          name="project_filter"
          value={selectedProjectId ?? ""}
          onChange={(e) => setSelectedProjectId(e.target.value ? Number(e.target.value) : null)}
          className="excel-input w-full text-[12px] py-1"
        >
          <option value="">Barcha loyihalar (Jamlanma)</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Sheet Tabs List */}
      <nav className="flex-1 overflow-y-auto divide-y divide-[#E5E7EB]" aria-label="Asosiy bo'limlar">
        {SHEET_TABS.map((item, index) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3 py-2 text-[13px] transition-colors ${
                  isActive
                    ? "bg-[#107C41] text-white font-semibold"
                    : "bg-white text-gray-800 hover:bg-[#F3F4F6]"
                }`
              }
            >
              {({ isActive }) => (
                <span className="flex items-center gap-2 truncate">
                  <span
                    className={`text-[11px] w-4 tabular-nums ${
                      isActive ? "text-white" : "text-gray-600"
                    }`}
                  >
                    {index + 1}.
                  </span>
                  {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{item.label}</span>
                </span>
              )}
            </NavLink>
          );
        })}

        {/* Direct Payroll link */}
        <NavLink
          to="/payroll"
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-2 px-3 py-2 text-[13px] ${
              isActive ? "bg-[#107C41] text-white font-semibold" : "bg-white text-gray-800 hover:bg-[#F3F4F6]"
            }`
          }
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span>Ishchilar haqi</span>
        </NavLink>
      </nav>

      {/* Bottom Operational & Admin Section */}
      <div className="border-t border-[#D1D5DB] bg-[#F9FAFB] divide-y divide-[#E5E7EB]">
        {canWrite && (
          <>
            <NavLink
              to="/operator-desk"
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 text-[12px] font-semibold ${
                  isActive
                    ? "bg-[#107C41] text-white"
                    : "text-[#107C41] hover:bg-emerald-50"
                }`
              }
            >
              <PlusSquare className="w-4 h-4 shrink-0" />
              <span>Kirim-chiqim kiritish</span>
            </NavLink>
            <NavLink
              to="/operator-desk?tab=transfer"
              onClick={() => setMobileOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-[12px] font-medium text-gray-800 hover:bg-[#F3F4F6]"
            >
              <ArrowLeftRight className="w-4 h-4 shrink-0 text-gray-600" />
              <span>Obyektlararo ko&apos;chirish</span>
            </NavLink>
          </>
        )}

        <NavLink
          to="/reports"
          onClick={() => setMobileOpen(false)}
          className={({ isActive }) =>
            `flex items-center gap-2 px-3 py-2 text-[12px] font-medium ${
              isActive ? "bg-[#107C41] text-white" : "text-gray-800 hover:bg-[#F3F4F6]"
            }`
          }
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" />
          <span>Hisobotlar (Excel/PDF)</span>
        </NavLink>

        {isSuperAdmin && (
          <NavLink
            to="/admin-panel"
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2 px-3 py-2 text-[12px] font-medium ${
                isActive ? "bg-[#107C41] text-white" : "text-gray-800 hover:bg-[#F3F4F6]"
              }`
            }
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Foydalanuvchilar / Loyihalar</span>
          </NavLink>
        )}

        {/* User Footer */}
        <div className="px-3 py-2 flex items-center justify-between gap-2 bg-[#F3F4F6]">
          <div className="min-w-0">
            <div className="text-[12px] font-semibold text-gray-900 truncate">
              {user?.full_name || user?.username}
            </div>
            <div className="text-[11px] text-gray-600 truncate">
              {user ? roleLabel(user.role) : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Chiqish"
            aria-label="Tizimdan chiqish"
            className="min-w-[32px] min-h-[32px] flex items-center justify-center border border-[#D1D5DB] bg-white hover:bg-red-50 hover:text-[#B91C1C] text-gray-700"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-white text-gray-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Top Bar */}
        <header className="h-11 bg-[#F3F4F6] border-b border-[#D1D5DB] px-3 flex items-center justify-between gap-2 sticky top-0 z-20">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-1 border border-[#D1D5DB] bg-white"
              aria-label="Menyuni ochish"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-[12px] font-semibold text-gray-700 truncate">
              {selectedProjectId
                ? projects.find((p) => p.id === selectedProjectId)?.name ?? "Tanlangan loyiha"
                : "Barcha loyihalar (Umumiy jamlanma)"}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold border ${
                wsConnected
                  ? "border-[#15803D] bg-emerald-50 text-[#15803D]"
                  : "border-[#D1D5DB] bg-white text-gray-500"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  wsConnected ? "bg-[#15803D]" : "bg-gray-400"
                }`}
              />
              {wsConnected ? "Jonli" : "Ulanmoqda..."}
            </span>
          </div>
        </header>

        <main className="flex-1 p-3 lg:p-4 overflow-x-auto">
          <Outlet />
        </main>
      </div>

      <ToastStack />
    </div>
  );
}
