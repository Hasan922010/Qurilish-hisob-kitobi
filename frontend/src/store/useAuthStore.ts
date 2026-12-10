import { create } from "zustand";
import type { User } from "../types";

interface AuthState {
  accessToken: string | null;
  user: User | null;
  authChecked: boolean;
  setAuth: (access: string, user: User) => void;
  setUser: (user: User) => void;
  setAccessToken: (access: string) => void;
  setAuthChecked: (checked: boolean) => void;
  logout: () => void;
}

// Tokens stay in memory only; the 7-day refresh token lives in an HttpOnly cookie.
export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  authChecked: false,
  setAuth: (accessToken, user) => set({ accessToken, user, authChecked: true }),
  setUser: (user) => set({ user }),
  setAccessToken: (accessToken) => set({ accessToken }),
  setAuthChecked: (authChecked) => set({ authChecked }),
  logout: () => set({ accessToken: null, user: null, authChecked: true }),
}));
