import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { apiClient } from "./api/client";
import { Layout } from "./components/Layout";
import { hasSessionHint, useAuthStore } from "./store/useAuthStore";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { MaterialsHubPage } from "./pages/MaterialsHubPage";
import { MaterialCategoryPage } from "./pages/MaterialCategoryPage";
import { DailyExpensesPage } from "./pages/DailyExpensesPage";
import { HousingPage } from "./pages/HousingPage";
import { PayrollPage } from "./pages/PayrollPage";
import { OperatorDeskPage } from "./pages/OperatorDeskPage";
import { ReportsPage } from "./pages/ReportsPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { UserRole } from "./types";

const MonthlyChartsPage = lazy(() =>
  import("./pages/MonthlyChartsPage").then((m) => ({ default: m.MonthlyChartsPage }))
);
const AdminPanelPage = lazy(() =>
  import("./pages/AdminPanelPage").then((m) => ({ default: m.AdminPanelPage }))
);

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
            <Route path="materials" element={<MaterialsHubPage />} />
            <Route path="materials/:code" element={<MaterialCategoryPage />} />
            <Route
              path="monthly-charts"
              element={
                <Suspense fallback={<div className="p-4 text-gray-500">Yuklanmoqda...</div>}>
                  <MonthlyChartsPage />
                </Suspense>
              }
            />
            <Route path="daily-expenses" element={<DailyExpensesPage />} />
            <Route path="housing" element={<HousingPage />} />
            <Route path="payroll" element={<PayrollPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route
              path="operator-desk"
              element={
                <ProtectedRoute roles={["SUPERADMIN", "OPERATOR"]}>
                  <OperatorDeskPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="admin-panel"
              element={
                <ProtectedRoute roles={["SUPERADMIN"]}>
                  <Suspense fallback={<div className="p-4 text-gray-500">Yuklanmoqda...</div>}>
                    <AdminPanelPage />
                  </Suspense>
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
