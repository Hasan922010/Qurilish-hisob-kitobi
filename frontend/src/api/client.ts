import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import { useAuthStore } from "../store/useAuthStore";

export const API_BASE_URL =
  import.meta.env.VITE_API_URL || `${window.location.origin}/api`;

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15_000,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().accessToken;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let isRefreshing = false;
let pendingQueue: Array<(token: string | null) => void> = [];

function resolveQueue(token: string | null) {
  pendingQueue.forEach((cb) => cb(token));
  pendingQueue = [];
}

apiClient.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };
    const isAuthPath = original?.url?.includes("/auth/login/") || original?.url?.includes("/auth/refresh/");
    if (error.response?.status === 401 && original && !original._retry && !isAuthPath) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          pendingQueue.push((newToken) => {
            if (!newToken) return reject(error);
            original.headers.Authorization = `Bearer ${newToken}`;
            resolve(apiClient(original));
          });
        });
      }

      original._retry = true;
      isRefreshing = true;
      try {
        const res = await axios.post(
          `${API_BASE_URL}/auth/refresh/`,
          {},
          { timeout: 10_000, withCredentials: true }
        );
        const newAccess: string = res.data.access;
        if (res.data.user) {
          useAuthStore.getState().setAuth(newAccess, res.data.user);
        } else {
          useAuthStore.getState().setAccessToken(newAccess);
        }
        resolveQueue(newAccess);
        original.headers.Authorization = `Bearer ${newAccess}`;
        return apiClient(original);
      } catch (refreshErr) {
        resolveQueue(null);
        useAuthStore.getState().logout();
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);

export async function downloadReport(
  format: "excel" | "pdf",
  params: Record<string, string | number | undefined | null>,
  fallbackName: string
): Promise<void> {
  const cleanParams: Record<string, string> = {};
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      cleanParams[k] = String(v);
    }
  });
  const res = await apiClient.get(`/reports/export/${format}/`, {
    params: cleanParams,
    responseType: "blob",
    timeout: 60_000,
  });
  const url = window.URL.createObjectURL(new Blob([res.data]));
  const a = document.createElement("a");
  a.href = url;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data;
    if (typeof data === "string") {
      const trimmed = data.trim().toLowerCase();
      if (trimmed.startsWith("<!doctype") || trimmed.startsWith("<html") || trimmed.startsWith("<")) {
        const status = err.response?.status;
        return status
          ? `Server xatosi (${status}). Backend serverni qayta ishga tushirib ko'ring.`
          : "Serverdan kutilmagan HTML javobi keldi.";
      }
      return data;
    }
    if (data && typeof data === "object") {
      if ("detail" in data && typeof data.detail === "string") return data.detail;
      const firstVal = Object.values(data)[0];
      if (Array.isArray(firstVal) && typeof firstVal[0] === "string") return firstVal[0];
      if (typeof firstVal === "string") return firstVal;
    }
  }
  return "Xatolik yuz berdi. Qayta urinib ko'ring.";
}
