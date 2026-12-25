import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";
import { parseErrorPayload } from "../utils/errorHelpers";

export const API_BASE_URL =
  import.meta.env?.VITE_API_URL ||
  `${typeof window !== "undefined" ? window.location.origin : "http://localhost"}/api`;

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
        original._retry = true;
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
        const newAccess = res.data?.access;
        if (typeof newAccess !== "string" || !newAccess) {
          throw new Error("Refresh response missing access token");
        }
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
  try {
    const res = await apiClient.get(`/reports/export/${format}/`, {
      params: cleanParams,
      responseType: "blob",
      timeout: 60_000,
    });
    const contentType = typeof res.headers?.["content-type"] === "string" ? res.headers["content-type"] : undefined;
    const url = window.URL.createObjectURL(
      contentType ? new Blob([res.data], { type: contentType }) : new Blob([res.data])
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  } catch (err) {
    let msg = extractErrorMessage(err);
    if (axios.isAxiosError(err) && err.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        try {
          msg = parseErrorPayload(JSON.parse(text), err.response.status);
        } catch {
          msg = parseErrorPayload(text, err.response.status);
        }
      } catch {
        // fallback to generic message
      }
    }
    useUIStore.getState().addToast("error", msg);
  }
}

export { parseErrorPayload };

export function extractErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    if (!err.response && err.message) {
      return err.code ? `${err.message} (${err.code})` : err.message;
    }
    return parseErrorPayload(err.response?.data, err.response?.status);
  }
  return "Xatolik yuz berdi. Qayta urinib ko'ring.";
}
