import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  BookOpenCheck,
  Calculator,
  CalendarDays,
  FileSpreadsheet,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  Plus,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { useRealtimeDashboard } from "../hooks/useRealtimeDashboard";
import { roleLabel } from "../utils/format";
import { CatalogSelect } from "./CatalogSelect";
import { ToastStack } from "./ToastStack";
import type { ConstructionProject, Paginated, SystemSettings } from "../types";

const PRIMARY_NAV = [
  { to: "/", label: "Asosiy panel", icon: LayoutGrid, exact: true },
  { to: "/materials", label: "Qurilish mahsulotlari", icon: Package, exact: false },
  { to: "/calculator", label: "Kalkulyator", icon: Calculator, exact: false },
  { to: "/payroll", label: "Ishchilar haqi", icon: Users, exact: false },
  { to: "/housing", label: "Uylar va ijara", icon: Home, exact: false },
  { to: "/daily-expenses", label: "Kunlik xarajat", icon: CalendarDays, exact: false },
  { to: "/director-cash", label: "Boshliqlar kassa", icon: Wallet, exact: false },
  { to: "/opening-balances", label: "Boshlang'ich qoldiq", icon: BookOpenCheck, exact: false },
  { to: "/monthly-charts", label: "Oylik grafik", icon: BarChart3, exact: false },
];

export function Layout() {
  useRealtimeDashboard();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useUIStore((s) => s.setSelectedProjectId);
  const wsConnected = useUIStore((s) => s.wsConnected);
  const compactTables = useUIStore((s) => s.prefs.compactTables);

  useEffect(() => {
    document.documentElement.classList.toggle("compact-mode", compactTables);
  }, [compactTables]);

  useEffect(() => {
    if (!mobileOpen) return;
    drawerRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Menyuni yopish"]')?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
  });

  const { data: sysSettings } = useQuery<SystemSettings>({
    queryKey: ["system-settings"],
    queryFn: async () => (await apiClient.get("/auth/settings/")).data,
    staleTime: 60_000,
  });

  const projects = projectsData?.results ?? [];
  const companyName = sysSettings?.company_name || "BinoHisob";
  const companySubtitle = sysSettings?.company_subtitle || "Qurilish nazorati";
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

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 px-3 py-2 rounded-[5px] text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-1 ${
      isActive
        ? "bg-[#107C41] text-white font-semibold"
        : "text-slate-700 hover:bg-[#F1F5F9] hover:text-slate-900"
    }`;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#E2E8F0] w-56 select-none">
      {/* Brand header */}
      <div className="h-12 px-3 bg-[#107C41] text-white flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/logo.svg"
            alt=""
            aria-hidden="true"
            width={28}
            height={28}
            className="w-7 h-7 rounded-[6px] shrink-0 ring-1 ring-white/25"
          />
          <div className="leading-tight min-w-0">
            <div className="font-bold text-[14px] tracking-tight truncate">{companyName}</div>
            <div className="text-[11px] text-white truncate">{companySubtitle}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            menuBtnRef.current?.focus();
          }}
          className="lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-[5px] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Menyuni yopish"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 overflow-y-auto p-2 space-y-0.5" aria-label="Asosiy bo'limlar">
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              onClick={() => setMobileOpen(false)}
              className={navLinkClass}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}

        <div className="my-2 border-t border-[#E2E8F0]" />

        <NavLink
          to="/reports"
          onClick={() => setMobileOpen(false)}
          className={navLinkClass}
        >
          <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Hisobotlar</span>
        </NavLink>

        <NavLink
          to="/settings"
          onClick={() => setMobileOpen(false)}
          className={navLinkClass}
        >
          <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Sozlanmalar</span>
        </NavLink>

        {isSuperAdmin && (
          <NavLink
            to="/admin-panel"
            onClick={() => setMobileOpen(false)}
            className={navLinkClass}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Boshqaruv</span>
          </NavLink>
        )}
      </nav>

      {/* User Footer */}
      <div className="p-2.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] font-semibold text-slate-900 truncate">
            {user?.full_name || user?.username}
          </div>
          <div className="text-[11px] text-slate-600 truncate">
            {user ? roleLabel(user.role) : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          title="Chiqish"
          aria-label="Tizimdan chiqish"
          className="min-w-[32px] min-h-[32px] rounded-[5px] flex items-center justify-center border border-[#CBD5E1] bg-white hover:bg-red-50 hover:text-[#B91C1C] text-slate-700"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-[#107C41] focus:text-white focus:px-3 focus:py-2 focus:rounded-[5px] focus:text-[13px] focus:font-semibold"
      >
        Asosiy kontentga o&apos;tish
      </a>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          ref={drawerRef}
          role="dialog"
          aria-modal="true"
          aria-label="Asosiy menyu"
          className="fixed inset-0 z-40 lg:hidden flex"
        >
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Global Sticky Top Bar: Project Selector + Quick CTA + Live Status */}
        <header className="h-12 bg-white border-b border-[#E2E8F0] px-3 lg:px-5 flex items-center justify-between gap-2 sticky top-0 z-20">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              ref={menuBtnRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden min-w-[40px] min-h-[40px] shrink-0 rounded-[5px] flex items-center justify-center border border-[#CBD5E1] bg-white text-slate-700"
              aria-label="Menyuni ochish"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="max-w-[270px] w-full min-w-0 flex-1">
              <CatalogSelect
                kind="project"
                id="topbar-project-filter"
                ariaLabel="Loyiha (obyekt) filtri"
                variant="form"
                value={selectedProjectId ? String(selectedProjectId) : ""}
                onChange={(v) => setSelectedProjectId(v ? Number(v) : null)}
                emptyLabel="Barcha loyihalar (Jamlanma)"
                searchPlaceholder="Obyektni izlash..."
                options={projects.map((p) => ({
                  value: String(p.id),
                  label: p.name,
                  keywords: `${p.code} ${p.address}`,
                }))}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sysSettings?.is_test_mode && (
              <button
                type="button"
                onClick={() => navigate(isSuperAdmin ? "/settings?tab=system" : "/settings")}
                title="Sinov (Test) rejimi faol — tayyor bo'lgach Sozlanmalardan Real rejimga o'tkazing"
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] text-[11px] font-semibold border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors"
              >
                <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                <span>Sinov rejimi</span>
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={() => navigate("/operator-desk")}
                className="excel-btn-primary text-[12.5px] py-1.5"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Kirim / Chiqim</span>
                <span className="sm:hidden">Kiritish</span>
              </button>
            )}
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] text-[11px] font-semibold border ${
                wsConnected
                  ? "border-[#15803D]/30 bg-emerald-50 text-[#15803D]"
                  : "border-[#CBD5E1] bg-[#F8FAFC] text-slate-600"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  wsConnected ? "bg-[#15803D]" : "bg-slate-400"
                }`}
              />
              {wsConnected ? "Jonli" : "Ulanmoqda"}
            </span>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-3 lg:p-5 max-w-[1440px] w-full mx-auto focus:outline-none">
          <Outlet />
        </main>
      </div>

      <ToastStack />
    </div>
  );
}
