import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../api/client";
import { useAuthStore } from "../store/useAuthStore";
import { useUIStore } from "../store/useUIStore";

function resolveWsBaseUrl(): string {
  const raw = import.meta.env.VITE_WS_URL?.trim();
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  if (!raw) {
    return `${proto}//${window.location.host}/ws`;
  }
  if (raw.startsWith("/")) {
    return `${proto}//${window.location.host}${raw.replace(/\/$/, "")}`;
  }
  return raw.replace(/\/$/, "");
}

const MAX_WS_RETRIES = 10;

export function useRealtimeDashboard() {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);
  const selectedProjectId = useUIStore((s) => s.selectedProjectId);
  const setWsConnected = useUIStore((s) => s.setWsConnected);
  const addToast = useUIStore((s) => s.addToast);
  const retryRef = useRef(0);

  useEffect(() => {
    if (!accessToken) {
      setWsConnected(false);
      return;
    }

    let socket: WebSocket | null = null;
    let timer: number | null = null;
    let closedByEffect = false;

    const connect = async () => {
      let ticket: string;
      try {
        const res = await apiClient.post<{ ticket: string }>("/auth/ws-ticket/");
        ticket = res.data.ticket;
      } catch {
        if (!closedByEffect && retryRef.current < MAX_WS_RETRIES) {
          const delay = Math.min(15000, 1500 * Math.pow(1.6, retryRef.current));
          retryRef.current += 1;
          timer = window.setTimeout(connect, delay);
        }
        return;
      }
      if (closedByEffect) return;

      const wsBase = resolveWsBaseUrl();
      const path = selectedProjectId ? `/projects/${selectedProjectId}/` : "/dashboard/";
      const url = `${wsBase}${path}?ticket=${encodeURIComponent(ticket)}`;

      socket = new WebSocket(url);

      socket.onopen = () => {
        retryRef.current = 0;
        setWsConnected(true);
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.event_type === "CONNECTED") return;

          const allowToast = useUIStore.getState().prefs.toastNotifications;
          if (allowToast) {
            if (msg.event_type === "LOW_STOCK_ALERT" && msg.alert) {
              addToast(
                "warning",
                `Kam qoldiq! ${msg.alert.project_name}: ${msg.alert.material_name} (${msg.alert.remaining} ${msg.alert.unit} qoldi)`
              );
            } else if (msg.event_type === "CANCELLED_TRANSACTION" && msg.feed_item) {
              addToast("warning", msg.feed_item.summary);
            } else if (msg.event_type === "NEW_TRANSACTION" && msg.feed_item) {
              addToast("success", msg.feed_item.summary);
            } else if (msg.event_type === "SYSTEM_RESET") {
              addToast("info", "Tizim bazasi yangilandi (test ma'lumotlari tozalandi).");
            }
          }

          if (msg.event_type === "SYSTEM_RESET") {
            queryClient.invalidateQueries();
            return;
          }

          // Invalidate cached queries so role-scoped tables and 4x4 cards update live
          queryClient.invalidateQueries({ queryKey: ["dashboard"] });
          queryClient.invalidateQueries({ queryKey: ["category-summary"] });
          queryClient.invalidateQueries({ queryKey: ["material-incomes"] });
          queryClient.invalidateQueries({ queryKey: ["material-expenses"] });
          queryClient.invalidateQueries({ queryKey: ["material-transfers"] });
          queryClient.invalidateQueries({ queryKey: ["supplier-payments"] });
          queryClient.invalidateQueries({ queryKey: ["project-stocks"] });
          queryClient.invalidateQueries({ queryKey: ["daily-expenses"] });
          queryClient.invalidateQueries({ queryKey: ["monthly-charts"] });
          queryClient.invalidateQueries({ queryKey: ["worker-payroll"] });
          queryClient.invalidateQueries({ queryKey: ["house-purchases"] });
          queryClient.invalidateQueries({ queryKey: ["house-purchase-payments"] });
          queryClient.invalidateQueries({ queryKey: ["apartment-allowances"] });
          queryClient.invalidateQueries({ queryKey: ["desk-recent"] });
          queryClient.invalidateQueries({ queryKey: ["desk-doc"] });
          queryClient.invalidateQueries({ queryKey: ["opening-stocks"] });
          queryClient.invalidateQueries({ queryKey: ["opening-supplier-debts"] });
          queryClient.invalidateQueries({ queryKey: ["debtors"] });
          queryClient.invalidateQueries({ queryKey: ["debtor-payments"] });
          queryClient.invalidateQueries({ queryKey: ["director-cash"] });
          queryClient.invalidateQueries({ queryKey: ["opening-revenues"] });
        } catch {
          // ignore malformed frames
        }
      };

      socket.onclose = (event) => {
        setWsConnected(false);
        // Stop retrying on permanent auth/permission close codes or retry cap
        if (closedByEffect || event.code === 4001 || event.code === 4003) return;
        if (retryRef.current >= MAX_WS_RETRIES) {
          addToast("warning", "Jonli aloqa uzildi. Qayta ulash uchun sahifani yangilang.");
          return;
        }
        const delay = Math.min(15000, 1500 * Math.pow(1.6, retryRef.current));
        retryRef.current += 1;
        timer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        socket?.close();
      };
    };

    // Short defer avoids StrictMode double-mount closing a half-open socket in dev
    timer = window.setTimeout(connect, 50);

    return () => {
      closedByEffect = true;
      if (timer) window.clearTimeout(timer);
      if (
        socket &&
        (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
      ) {
        socket.close();
      }
      setWsConnected(false);
    };
  }, [accessToken, selectedProjectId, queryClient, setWsConnected, addToast]);
}
