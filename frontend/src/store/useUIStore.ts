import { create } from "zustand";

export interface ToastMessage {
  id: string;
  type: "info" | "success" | "warning" | "error";
  text: string;
}

interface UIState {
  selectedProjectId: number | null;
  wsConnected: boolean;
  toasts: ToastMessage[];
  setSelectedProjectId: (id: number | null) => void;
  setWsConnected: (connected: boolean) => void;
  addToast: (type: ToastMessage["type"], text: string) => void;
  removeToast: (id: string) => void;
}

export const useUIStore = create<UIState>((set) => ({
  selectedProjectId: null,
  wsConnected: false,
  toasts: [],
  setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  addToast: (type, text) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, type, text }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 5000);
  },
  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
