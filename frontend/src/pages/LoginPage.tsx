import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { LogIn } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import type { User } from "../types";

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setAuth = useAuthStore((s) => s.setAuth);
  const accessToken = useAuthStore((s) => s.accessToken);
  const currentUser = useAuthStore((s) => s.user);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const from = (location.state as { from?: string } | null)?.from;
  const targetRoute = from && from !== "/login" ? from : "/";

  if (accessToken && currentUser) {
    return <Navigate to={targetRoute} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiClient.post<{ access: string; user: User }>(
        "/auth/login/",
        { username: username.trim(), password }
      );
      setAuth(res.data.access, res.data.user);
      navigate(targetRoute, { replace: true });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F3F4F6] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-[#D1D5DB]">
        <div className="bg-[#107C41] text-white px-5 py-4 flex items-center gap-3 border-b border-[#0B5C2F]">
          <img
            src="/logo.svg"
            alt=""
            aria-hidden="true"
            width={40}
            height={40}
            className="w-10 h-10 rounded-[8px] shrink-0 ring-1 ring-white/25"
          />
          <div>
            <h1 className="font-bold text-[16px] leading-tight">BinoHisob — QurilishERP</h1>
            <p className="text-[11px] text-white">Real-Time Hisob-Kitob va Moliyaviy Nazorat</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          <div>
            <label htmlFor="login-username" className="block text-[12px] font-semibold text-gray-700 mb-1">
              Login (Foydalanuvchi nomi)
            </label>
            <input
              id="login-username"
              name="username"
              type="text"
              autoComplete="username"
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Foydalanuvchi nomini kiriting"
              className="excel-input w-full min-h-[42px]"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-[12px] font-semibold text-gray-700 mb-1">
              Parol
            </label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="excel-input w-full min-h-[42px]"
            />
          </div>

          {error && (
            <div role="alert" className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="excel-btn-primary w-full justify-center py-2.5 min-h-[42px]"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            <span>{loading ? "Kirilmoqda..." : "Tizimga kirish"}</span>
          </button>
        </form>
      </div>
    </main>
  );
}
