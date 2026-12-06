import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2, LogIn } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import type { User } from "../types";

export function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await apiClient.post<{ access: string; refresh: string; user: User }>(
        "/auth/login/",
        { username: username.trim(), password }
      );
      setAuth(res.data.access, res.data.refresh, res.data.user);
      navigate("/");
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F3F4F6] flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white border border-[#D1D5DB]">
        <div className="bg-[#107C41] text-white px-5 py-4 flex items-center gap-2.5 border-b border-[#0B5C2F]">
          <Building2 className="w-6 h-6 shrink-0" />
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
              placeholder="Masalan: director yoki operator"
              className="excel-input w-full"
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
              className="excel-input w-full"
            />
          </div>

          {error && (
            <div className="border border-[#B91C1C] bg-red-50 text-[#B91C1C] px-3 py-2 text-[12px]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="excel-btn-primary w-full justify-center py-2"
          >
            <LogIn className="w-4 h-4" />
            <span>{loading ? "Kirilmoqda..." : "Tizimga kirish"}</span>
          </button>

          <div className="border-t border-[#E5E7EB] pt-3 text-[11px] text-gray-600 space-y-1">
            <div className="font-semibold text-gray-700">Demo kirish (seed_data yuklanganda):</div>
            <div>Superadmin: <code>admin</code> · Direktor: <code>director</code></div>
            <div>Operator: <code>operator</code> · Hisobchi: <code>accountant</code> · Prorab: <code>prorab</code></div>
          </div>
        </form>
      </div>
    </main>
  );
}
