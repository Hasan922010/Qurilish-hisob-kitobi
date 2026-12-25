import { useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  BookOpenCheck,
  Calculator,
  CalendarDays,
  ClipboardList,
  FileSpreadsheet,
  Home,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";
import { apiClient } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { useRealtimeDashboard } from "../hooks/useRealtimeDashboard";
import { roleLabel } from "../utils/format";
import { trapFocusOnTab } from "./ListShell";
import { CatalogSelect } from "./CatalogSelect";
import { CommandPalette, type QuickJumpItem } from "./CommandPalette";
import { ToastStack } from "./ToastStack";
import type { ConstructionProject, MaterialCategory, Paginated, SystemSettings } from "../types";

interface NavGroup {
  title: string;
  items: {
    to: string;
    label: string;
    icon: typeof LayoutGrid;
    exact?: boolean;
    requiresWrite?: boolean;
    requiresAdmin?: boolean;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: "Asosiy",
    items: [
      { to: "/", label: "Asosiy panel", icon: LayoutGrid, exact: true },
      { to: "/operator-desk", label: "1C Kirim / Chiqim", icon: ClipboardList, requiresWrite: true },
    ],
  },
  {
    title: "Ombor va Materiallar",
    items: [
      { to: "/materials", label: "Qurilish mahsulotlari", icon: Package },
      { to: "/food", label: "Oziq-ovqat", icon: UtensilsCrossed },
      { to: "/calculator", label: "Kalkulyator", icon: Calculator },
    ],
  },
  {
    title: "Moliya va Kassa",
    items: [
      { to: "/daily-expenses", label: "Kunlik xarajat", icon: CalendarDays },
      { to: "/director-cash", label: "Boshliqlar kassa", icon: Wallet },
      { to: "/opening-balances", label: "Boshlang'ich qoldiq", icon: BookOpenCheck },
    ],
  },
  {
    title: "Kadrlar va Uylar",
    items: [
      { to: "/payroll", label: "Ishchilar haqi", icon: Users },
      { to: "/houses", label: "Sotib olingan uylar", icon: Home },
      { to: "/rent", label: "Kvartira puli (Ijara)", icon: KeyRound },
    ],
  },
  {
    title: "Tahlil va Tizim",
    items: [
      { to: "/reports", label: "Hisobotlar", icon: FileSpreadsheet },
      { to: "/monthly-charts", label: "Oylik grafik", icon: BarChart3 },
      { to: "/settings", label: "Sozlanmalar", icon: Settings },
      { to: "/admin-panel", label: "Ma'lumotnomalar", icon: ShieldCheck, requiresAdmin: true },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  "/": "Asosiy panel",
  "/operator-desk": "1C Kirim / Chiqim",
  "/materials": "Qurilish mahsulotlari",
  "/food": "Oziq-ovqat",
  "/calculator": "Kalkulyator",
  "/daily-expenses": "Kunlik xarajat",
  "/director-cash": "Boshliqlar kassa",
  "/opening-balances": "Boshlang'ich qoldiq",
  "/payroll": "Ishchilar haqi",
  "/houses": "Sotib olingan uylar",
  "/rent": "Kvartira puli (Ijara)",
  "/reports": "Hisobotlar",
  "/monthly-charts": "Oylik grafik",
  "/settings": "Sozlanmalar",
  "/admin-panel": "Ma'lumotnomalar",
};

export function Layout() {
  useRealtimeDashboard();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useUIStore((s) => s.setSelectedProjectId);
  const wsConnected = useUIStore((s) => s.wsConnected);
  const compactTables = useUIStore((s) => s.prefs.compactTables);
  const openTabs = useUIStore((s) => s.openTabs);
  const pushOpenTab = useUIStore((s) => s.pushOpenTab);
  const closeOpenTab = useUIStore((s) => s.closeOpenTab);

  useEffect(() => {
    document.documentElement.classList.toggle("compact-mode", compactTables);
  }, [compactTables]);

  // Global Ctrl+K quick jump hotkey
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    drawerRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Menyuni yopish"]')?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
        menuBtnRef.current?.focus();
        return;
      }
      trapFocusOnTab(drawerRef.current, e);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const { data: projectsData } = useQuery<Paginated<ConstructionProject>>({
    queryKey: ["projects"],
    queryFn: async () => (await apiClient.get("/projects/", { params: { page_size: 500 } })).data,
  });

  const { data: categories = [] } = useQuery<MaterialCategory[]>({
    queryKey: ["categories"],
    queryFn: async () => (await apiClient.get("/warehouse/categories/")).data,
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

  // Sync active route into the 1C open-windows strip
  useEffect(() => {
    const path = location.pathname;
    let label = ROUTE_TITLES[path];
    if (!label && path.startsWith("/materials/")) {
      const code = path.replace("/materials/", "");
      const cat = categories.find((c) => c.code === code);
      label = cat ? cat.name : code;
    }
    if (label) pushOpenTab(path, label);
  }, [location.pathname, categories, pushOpenTab]);

  const quickJumpItems = useMemo<QuickJumpItem[]>(() => {
    const items: QuickJumpItem[] = [];
    for (const grp of NAV_GROUPS) {
      for (const it of grp.items) {
        if (it.requiresWrite && !canWrite) continue;
        if (it.requiresAdmin && !isSuperAdmin) continue;
        items.push({
          id: `nav:${it.to}`,
          group: grp.title,
          label: it.label,
          onSelect: () => navigate(it.to),
        });
      }
    }
    if (canWrite) {
      for (const [k, lbl] of [
        ["income", "Yangi Kirim hujjati"],
        ["expense", "Yangi Material sarfi"],
        ["transfer", "Obyektlararo ko'chirish"],
        ["payment", "Yetkazib beruvchiga to'lov"],
        ["payroll", "Ish haqi / Xarajat hujjati"],
        ["houses", "Uylar xaridi / to'lovi"],
        ["rent", "Kvartira puli (Ijara)"],
        ["revenue", "Pul yig'imi / Tushum"],
      ] as const) {
        items.push({
          id: `desk:${k}`,
          group: "1C Hujjat",
          label: lbl,
          onSelect: () => navigate(`/operator-desk?tab=${k}&mode=form`),
        });
      }
    }
    for (const cat of categories) {
      items.push({
        id: `cat:${cat.code}`,
        group: cat.code === "FOOD" ? "Oziq-ovqat" : "Material",
        label: cat.name,
        keywords: cat.code,
        onSelect: () => navigate(cat.code === "FOOD" ? "/food" : `/materials/${cat.code}`),
      });
    }
    for (const proj of projects) {
      items.push({
        id: `proj:${proj.id}`,
        group: "Loyiha filtri",
        label: proj.name,
        keywords: `${proj.code} ${proj.address}`,
        onSelect: () => setSelectedProjectId(proj.id),
      });
    }
    return items;
  }, [canWrite, isSuperAdmin, categories, projects, navigate, setSelectedProjectId]);

  const handleLogout = async () => {
    try {
      await apiClient.post("/auth/logout/");
    } catch {
      // Clear local session even if network fails
    }
    logout();
    queryClient.clear();
    navigate("/login");
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-1 ${
      isActive
        ? "bg-[#107C41] text-white font-semibold"
        : "text-slate-700 hover:bg-[#F1F5F9] hover:text-slate-900"
    }`;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#CBD5E1] w-56 select-none">
      {/* Brand header */}
      <div className="h-11 px-3 bg-[#107C41] text-white flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/logo.svg"
            alt=""
            aria-hidden="true"
            width={26}
            height={26}
            className="w-7 h-7 rounded-[5px] shrink-0 ring-1 ring-white/25"
          />
          <div className="leading-tight min-w-0">
            <div className="font-bold text-[13.5px] tracking-tight truncate">{companyName}</div>
            <div className="text-[10.5px] text-white/90 truncate">{companySubtitle}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            menuBtnRef.current?.focus();
          }}
          className="lg:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-[4px] text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          aria-label="Menyuni yopish"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped 1C Navigation */}
      <nav className="flex-1 overflow-y-auto px-2 pb-2" aria-label="Asosiy bo'limlar">
        {NAV_GROUPS.map((group) => {
          const visible = group.items.filter(
            (it) => (!it.requiresWrite || canWrite) && (!it.requiresAdmin || isSuperAdmin)
          );
          if (visible.length === 0) return null;
          return (
            <div key={group.title} className="mb-1">
              <div className="nav-group-label">{group.title}</div>
              <div className="space-y-0.5">
                {visible.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.exact}
                      onClick={() => setMobileOpen(false)}
                      className={navLinkClass}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* User Footer */}
      <div className="p-2 border-t border-[#CBD5E1] bg-[#F8FAFC] flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] font-semibold text-slate-900 truncate">
            {user?.full_name || user?.username}
          </div>
          <div className="text-[10.5px] text-slate-600 truncate">
            {user ? roleLabel(user.role) : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          title="Chiqish"
          aria-label="Tizimdan chiqish"
          className="min-w-[30px] min-h-[30px] rounded-[4px] flex items-center justify-center border border-[#CBD5E1] bg-white hover:bg-red-50 hover:text-[#B91C1C] text-slate-700"
        >
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F3F4F6] text-slate-900">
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
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => {
              setMobileOpen(false);
              menuBtnRef.current?.focus();
            }}
          />
          <div className="relative z-50 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Global Sticky Top Bar */}
        <header className="min-h-11 sm:h-11 py-1.5 sm:py-0 bg-white border-b border-[#CBD5E1] px-3 lg:px-5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sticky top-0 z-20">
          <div className="contents sm:flex sm:items-center sm:gap-2 sm:min-w-0 sm:flex-1">
            <button
              ref={menuBtnRef}
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden min-w-[38px] min-h-[38px] shrink-0 rounded-[4px] flex items-center justify-center border border-[#CBD5E1] bg-white text-slate-700"
              aria-label="Menyuni ochish"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="order-last basis-full w-full sm:order-none sm:basis-auto sm:max-w-[260px] sm:flex-1 min-w-0">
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

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Tezkor o'tish va qidiruv"
              className="md:hidden min-w-[38px] min-h-[38px] shrink-0 rounded-[4px] flex items-center justify-center border border-[#CBD5E1] bg-[#F8FAFC] text-slate-700"
            >
              <Search className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="hidden md:inline-flex items-center gap-2 px-2.5 py-1 rounded-[4px] border border-[#CBD5E1] bg-[#F8FAFC] hover:bg-slate-100 text-[12px] text-slate-600"
              title="Tezkor o'tish (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              <span>Tezkor o&apos;tish...</span>
              <kbd className="px-1 py-0.5 text-[10px] rounded bg-white border border-[#CBD5E1] text-slate-500">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto sm:ml-0">
            {sysSettings?.is_test_mode && (
              <button
                type="button"
                onClick={() => navigate(isSuperAdmin ? "/settings?tab=system" : "/settings")}
                title="Sinov rejimi faol (Test) — tayyor bo'lgach Sozlanmalardan Real rejimga o'tkazing"
                aria-label="Sinov rejimi faol (Test)"
                className="inline-flex items-center gap-1.5 px-2 md:px-2.5 py-1 rounded-[4px] text-[11px] font-semibold border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors"
              >
                <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                <span className="hidden md:inline">Sinov rejimi</span>
                <span className="md:hidden">Test</span>
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={() => navigate("/operator-desk")}
                className="excel-btn-primary text-[12px] py-1"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Kirim / Chiqim</span>
                <span className="sm:hidden">Kiritish</span>
              </button>
            )}
            <span
              aria-label={wsConnected ? "Jonli aloqa faol" : "Ulanmoqda"}
              title={wsConnected ? "Jonli aloqa faol" : "Jonli aloqa ulanmoqda"}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-[4px] text-[11px] font-semibold border ${
                wsConnected
                  ? "border-[#15803D]/30 bg-emerald-50 text-[#15803D]"
                  : "border-[#CBD5E1] bg-[#F8FAFC] text-slate-600"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${wsConnected ? "bg-[#15803D]" : "bg-slate-400"}`} aria-hidden="true" />
              <span className="hidden sm:inline">{wsConnected ? "Jonli" : "Ulanmoqda"}</span>
            </span>
          </div>
        </header>

        {/* 1C Open Windows Tab Strip */}
        {openTabs.length > 1 && (
          <nav
            className="hidden sm:flex items-end gap-1 px-3 lg:px-5 pt-1 bg-white border-b border-[#CBD5E1] overflow-x-auto"
            aria-label="Ochiq oynalar"
          >
            {openTabs.map((t) => {
              const active = location.pathname === t.path;
              return (
                <div key={t.path} className={`window-tab ${active ? "window-tab-active" : ""}`}>
                  <button
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => navigate(t.path)}
                    className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#107C41] rounded truncate max-w-[160px]"
                  >
                    {t.label}
                  </button>
                  {t.path !== "/" && (
                    <button
                      type="button"
                      onClick={() => {
                        const fallback = openTabs.filter((x) => x.path !== t.path).slice(-1)[0]?.path || "/";
                        closeOpenTab(t.path);
                        if (active) navigate(fallback);
                      }}
                      aria-label={`${t.label} oynasini yopish`}
                      className="rounded min-w-[24px] min-h-[24px] inline-flex items-center justify-center p-1 hover:bg-slate-200 text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#107C41]"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </nav>
        )}

        <main id="main-content" tabIndex={-1} className="flex-1 p-3 lg:p-4 max-w-[1440px] w-full mx-auto focus:outline-none">
          <Outlet />
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={quickJumpItems}
        onNavigate={navigate}
      />
      <ToastStack />
    </div>
  );
}
