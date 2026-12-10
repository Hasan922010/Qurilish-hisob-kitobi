import { create } from "zustand";

export interface ToastMessage {
  id: string;
  type: "info" | "success" | "warning" | "error";
  text: string;
}

export interface UIPreferences {
  showDecimals: boolean;
  compactTables: boolean;
  toastNotifications: boolean;
}

const PREFS_KEY = "qurilish_ui_prefs_v1";

const DEFAULT_PREFS: UIPreferences = {
  showDecimals: false,
  compactTables: false,
  toastNotifications: true,
};

function loadPrefs(): UIPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: UIPreferences) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

interface UIState {
  selectedProjectId: number | null;
  wsConnected: boolean;
  toasts: ToastMessage[];
  prefs: UIPreferences;
  setSelectedProjectId: (id: number | null) => void;
  setWsConnected: (connected: boolean) => void;
  setPref: <K extends keyof UIPreferences>(key: K, value: UIPreferences[K]) => void;
  addToast: (type: ToastMessage["type"], text: string) => void;
  removeToast: (id: string) => void;
}

const initialPrefs = loadPrefs();

export const useUIStore = create<UIState>((set) => ({
  selectedProjectId: null,
  wsConnected: false,
  toasts: [],
  prefs: initialPrefs,
  setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  setPref: (key, value) =>
    set((s) => {
      const next = { ...s.prefs, [key]: value };
      savePrefs(next);
      return { prefs: next };
    }),
  addToast: (type, text) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, type, text }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 5000);
  },
  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
