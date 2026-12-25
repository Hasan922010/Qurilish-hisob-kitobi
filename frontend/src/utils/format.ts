import { useUIStore } from "../store/useUIStore";
import type { PaymentMethod, UserRole } from "../types";

export function formatMoney(
  value: string | number | null | undefined,
  opts?: { alwaysDecimals?: boolean }
): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return "0";
  const rounded = Math.round(num * 100) / 100;
  const hasFraction = Math.abs(rounded % 1) > 0.0001;
  const showDecimals = opts?.alwaysDecimals ?? useUIStore.getState().prefs.showDecimals;
  const fixed = showDecimals || hasFraction ? rounded.toFixed(2) : Math.round(rounded).toString();
  const parts = fixed.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return parts.length > 1 ? `${parts[0]}.${parts[1]}` : parts[0];
}

export function formatQty(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return "0";
  const fixed = Number.isInteger(num) ? num.toString() : num.toFixed(3).replace(/\.?0+$/, "");
  const parts = fixed.split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return parts.length > 1 ? `${parts[0]}.${parts[1]}` : parts[0];
}

export function roleLabel(role: UserRole): string {
  const map: Record<UserRole, string> = {
    SUPERADMIN: "Superadmin",
    OPERATOR: "Operator",
    DIRECTOR: "Boshliq (Direktor)",
    ACCOUNTANT: "Bosh hisobchi",
    PROJECT_MANAGER: "Prorab (Obyekt rahbari)",
    OBSERVER: "Kuzatuvchi",
  };
  return map[role] ?? role;
}

export function paymentMethodLabel(method: PaymentMethod): string {
  return method === "CASH" ? "Naqd pul" : "Shotdan";
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function shiftDateISO(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}
