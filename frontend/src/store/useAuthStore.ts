import { create } from "zustand";
import type { User } from "../types";

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: User | null;
  setAuth: (access: string, refresh: string, user: User) => void;
  setTokens: (access: string, refresh?: string) => void;
  setUser: (user: User) => void;
  logout: () => void;
}

const STORAGE_KEY = "qurilish_erp_auth";

function loadInitial(): { accessToken: string | null; refreshToken: string | null; user: User | null } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { accessToken: null, refreshToken: null, user: null };
    return JSON.parse(raw);
  } catch {
    return { accessToken: null, refreshToken: null, user: null };
  }
}

const initial = loadInitial();

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: initial.accessToken,
  refreshToken: initial.refreshToken,
  user: initial.user,
  setAuth: (accessToken, refreshToken, user) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ accessToken, refreshToken, user }));
    set({ accessToken, refreshToken, user });
  },
  setTokens: (accessToken, refreshToken) => {
    const next = {
      accessToken,
      refreshToken: refreshToken ?? get().refreshToken,
      user: get().user,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    set(next);
  },
  setUser: (user) => {
    const next = {
      accessToken: get().accessToken,
      refreshToken: get().refreshToken,
      user,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    set({ user });
  },
  logout: () => {
    localStorage.removeItem(STORAGE_KEY);
    set({ accessToken: null, refreshToken: null, user: null });
  },
}));
