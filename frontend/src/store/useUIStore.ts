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
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...parsed };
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

export interface OpenWindowTab {
  path: string;
  label: string;
}

interface UIState {
  selectedProjectId: number | null;
  wsConnected: boolean;
  toasts: ToastMessage[];
  prefs: UIPreferences;
  openTabs: OpenWindowTab[];
  setSelectedProjectId: (id: number | null) => void;
  setWsConnected: (connected: boolean) => void;
  setPref: <K extends keyof UIPreferences>(key: K, value: UIPreferences[K]) => void;
  addToast: (type: ToastMessage["type"], text: string) => void;
  removeToast: (id: string) => void;
  pushOpenTab: (path: string, label: string) => void;
  closeOpenTab: (path: string) => void;
  resetSessionUI: () => void;
}

const initialPrefs = loadPrefs();
const toastTimers = new Map<string, number>();

export const useUIStore = create<UIState>((set) => ({
  selectedProjectId: null,
  wsConnected: false,
  toasts: [],
  prefs: initialPrefs,
  openTabs: [{ path: "/", label: "Asosiy panel" }],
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
    const tid = window.setTimeout(() => {
      toastTimers.delete(id);
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 5000);
    toastTimers.set(id, tid);
  },
  removeToast: (id) => {
    const tid = toastTimers.get(id);
    if (tid !== undefined) {
      window.clearTimeout(tid);
      toastTimers.delete(id);
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  pushOpenTab: (path, label) =>
    set((s) => {
      const existing = s.openTabs.find((t) => t.path === path);
      if (existing) {
        if (existing.label === label) return s;
        return { openTabs: s.openTabs.map((t) => (t.path === path ? { path, label } : t)) };
      }
      const next = [...s.openTabs, { path, label }];
      // Keep home "/" pinned first and cap total open windows at 6
      return {
        openTabs: next.length > 6 ? [next[0], ...next.slice(-5)] : next,
      };
    }),
  closeOpenTab: (path) =>
    set((s) => ({
      openTabs: path === "/" ? s.openTabs : s.openTabs.filter((t) => t.path !== path),
    })),
  resetSessionUI: () => {
    toastTimers.forEach((tid) => window.clearTimeout(tid));
    toastTimers.clear();
    set({
      selectedProjectId: null,
      wsConnected: false,
      toasts: [],
      openTabs: [{ path: "/", label: "Asosiy panel" }],
    });
  },
}));
