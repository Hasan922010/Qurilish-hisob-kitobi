import { create } from "zustand";
import type { User } from "../types";
import { clearAllDrafts } from "../utils/drafts";
import { useUIStore } from "./useUIStore";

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

export const SESSION_HINT_KEY = "qurilish_has_session";

export function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

// Tokens stay in memory only; the 7-day refresh token lives in an HttpOnly cookie.
export const useAuthStore = create<AuthState>((set) => ({
  accessToken: null,
  user: null,
  authChecked: false,
  setAuth: (accessToken, user) => {
    try {
      localStorage.setItem(SESSION_HINT_KEY, "1");
    } catch {
      // ignore storage errors
    }
    set({ accessToken, user, authChecked: true });
  },
  setUser: (user) => set({ user }),
  setAccessToken: (accessToken) => set({ accessToken }),
  setAuthChecked: (authChecked) => set({ authChecked }),
  logout: () => {
    try {
      localStorage.removeItem(SESSION_HINT_KEY);
    } catch {
      // ignore storage errors
    }
    clearAllDrafts();
    useUIStore.getState().resetSessionUI();
    set({ accessToken: null, user: null, authChecked: true });
  },
}));
