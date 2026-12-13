import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { apiClient } from "./api/client";
import { Layout } from "./components/Layout";
import { hasSessionHint, useAuthStore } from "./store/useAuthStore";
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

function LazyRoute({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="p-4 text-gray-500">Yuklanmoqda...</div>}>
      {children}
    </Suspense>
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
  const token = useAuthStore((s) => s.accessToken);
  const user = useAuthStore((s) => s.user);
  const authChecked = useAuthStore((s) => s.authChecked);

  if (!authChecked) {
    return <div className="p-6 text-center text-gray-500">Yuklanmoqda...</div>;
  }
  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const setAuth = useAuthStore((s) => s.setAuth);
  const setAuthChecked = useAuthStore((s) => s.setAuthChecked);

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
          setAuthChecked(true);
        }
      })
      .catch(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [setAuth, setAuthChecked]);
  return (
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
  );
}

export default App;
