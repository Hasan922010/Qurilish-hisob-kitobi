import React, { Component, lazy, Suspense, useEffect, useRef } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useSearchParams } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { apiClient } from "./api/client";
import { Layout } from "./components/Layout";
import { hasSessionHint, SESSION_HINT_KEY, useAuthStore } from "./store/useAuthStore";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import type { UserRole } from "./types";

const MaterialsHubPage = lazy(() =>
  import("./pages/MaterialsHubPage").then((m) => ({ default: m.MaterialsHubPage }))
);
const MaterialCategoryPage = lazy(() =>
  import("./pages/MaterialCategoryPage").then((m) => ({ default: m.MaterialCategoryPage }))
);
const FoodPage = lazy(() =>
  import("./pages/FoodPage").then((m) => ({ default: m.FoodPage }))
);
const DailyExpensesPage = lazy(() =>
  import("./pages/DailyExpensesPage").then((m) => ({ default: m.DailyExpensesPage }))
);
const HousingPage = lazy(() =>
  import("./pages/HousingPage").then((m) => ({ default: m.HousingPage }))
);
const PayrollPage = lazy(() =>
  import("./pages/PayrollPage").then((m) => ({ default: m.PayrollPage }))
);
const OperatorDeskPage = lazy(() =>
  import("./pages/OperatorDeskPage").then((m) => ({ default: m.OperatorDeskPage }))
);
const ReportsPage = lazy(() =>
  import("./pages/ReportsPage").then((m) => ({ default: m.ReportsPage }))
);
const SettingsPage = lazy(() =>
  import("./pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);
const MonthlyChartsPage = lazy(() =>
  import("./pages/MonthlyChartsPage").then((m) => ({ default: m.MonthlyChartsPage }))
);
const AdminPanelPage = lazy(() =>
  import("./pages/AdminPanelPage").then((m) => ({ default: m.AdminPanelPage }))
);
const OpeningBalancesPage = lazy(() =>
  import("./pages/OpeningBalancesPage").then((m) => ({ default: m.OpeningBalancesPage }))
);
const DirectorCashPage = lazy(() =>
  import("./pages/DirectorCashPage").then((m) => ({ default: m.DirectorCashPage }))
);
const MaterialCalculatorPage = lazy(() =>
  import("./pages/MaterialCalculatorPage").then((m) => ({ default: m.MaterialCalculatorPage }))
);

function HousingLegacyRedirect() {
  const [params] = useSearchParams();
  return <Navigate to={params.get("tab") === "allowance" ? "/rent" : "/houses"} replace />;
}

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Kutilmagan xatolik yuz berdi." };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" className="min-h-[260px] flex items-center justify-center p-6">
          <div className="surface-card max-w-md w-full p-5 text-center space-y-3 border-red-300 bg-red-50/70">
            <h2 className="text-[15px] font-bold text-slate-900">Sahifani yuklashda xatolik yuz berdi</h2>
            <p className="text-[12.5px] text-slate-700">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="excel-btn-primary mx-auto"
            >
              Sahifani yangilash
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function LazyRoute({ children }: { children: React.ReactNode }) {
  return (
    <AppErrorBoundary>
      <Suspense fallback={<div role="status" className="p-4 text-gray-500">Yuklanmoqda...</div>}>
        {children}
      </Suspense>
    </AppErrorBoundary>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 10_000,
    },
  },
});

function ProtectedRoute({
  children,
  roles,
}: {
  children: React.ReactNode;
  roles?: UserRole[];
}) {
  const location = useLocation();
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const authChecked = useAuthStore((s) => s.authChecked);

  if (!authChecked) {
    return <div role="status" className="p-6 text-center text-gray-500">Yuklanmoqda...</div>;
  }
  if (!token || !user) {
    return <Navigate to="/login" state={{ from: `${location.pathname}${location.search}` }} replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const setAuthChecked = useAuthStore((s) => s.setAuthChecked);
  const logout = useAuthStore((s) => s.logout);
  const accessToken = useAuthStore((s) => s.accessToken);
  const hadTokenRef = useRef(false);

  useEffect(() => {
    if (hadTokenRef.current && !accessToken) {
      queryClient.clear();
    }
    hadTokenRef.current = Boolean(accessToken);
  }, [accessToken]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_HINT_KEY && e.newValue === null) {
        logout();
        queryClient.clear();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [logout]);

  useEffect(() => {
    if (!hasSessionHint()) {
      setAuthChecked(true);
      return;
    }
    let active = true;
    apiClient
      .post("/auth/refresh/")
      .then((res) => {
        if (active && res.data?.access && res.data?.user) {
          setAuth(res.data.access, res.data.user);
        } else if (active) {
          logout();
        }
      })
      .catch(() => {
        if (active) logout();
      });
    return () => {
      active = false;
    };
  }, [setAuth, setAuthChecked, logout]);
  return (
    <AppErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="materials" element={<LazyRoute><MaterialsHubPage /></LazyRoute>} />
            <Route path="materials/FOOD" element={<Navigate to="/food" replace />} />
            <Route path="materials/:code" element={<LazyRoute><MaterialCategoryPage /></LazyRoute>} />
            <Route path="food" element={<LazyRoute><FoodPage /></LazyRoute>} />
            <Route path="calculator" element={<LazyRoute><MaterialCalculatorPage /></LazyRoute>} />
            <Route path="monthly-charts" element={<LazyRoute><MonthlyChartsPage /></LazyRoute>} />
            <Route path="daily-expenses" element={<LazyRoute><DailyExpensesPage /></LazyRoute>} />
            <Route path="houses" element={<LazyRoute><HousingPage mode="purchases" /></LazyRoute>} />
            <Route path="rent" element={<LazyRoute><HousingPage mode="allowance" /></LazyRoute>} />
            <Route path="housing" element={<HousingLegacyRedirect />} />
            <Route path="payroll" element={<LazyRoute><PayrollPage /></LazyRoute>} />
            <Route path="director-cash" element={<LazyRoute><DirectorCashPage /></LazyRoute>} />
            <Route path="opening-balances" element={<LazyRoute><OpeningBalancesPage /></LazyRoute>} />
            <Route path="reports" element={<LazyRoute><ReportsPage /></LazyRoute>} />
            <Route path="settings" element={<LazyRoute><SettingsPage /></LazyRoute>} />
            <Route path="operator" element={<Navigate to="/operator-desk" replace />} />
            <Route
              path="operator-desk"
              element={
                <ProtectedRoute roles={["SUPERADMIN", "OPERATOR"]}>
                  <LazyRoute><OperatorDeskPage /></LazyRoute>
                </ProtectedRoute>
              }
            />
            <Route
              path="admin-panel"
              element={
                <ProtectedRoute roles={["SUPERADMIN"]}>
                  <LazyRoute><AdminPanelPage /></LazyRoute>
                </ProtectedRoute>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
    </AppErrorBoundary>
  );
}

export default App;
