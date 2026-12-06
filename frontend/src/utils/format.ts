import type { PaymentMethod, UserRole } from "../types";

export function formatMoney(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return "0.00";
  const parts = num.toFixed(2).split(".");
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${parts[0]}.${parts[1]}`;
}

export function formatQty(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return "0";
  const fixed = Number.isInteger(num) ? num.toString() : num.toFixed(2);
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
  };
  return map[role] ?? role;
}

export function paymentMethodLabel(method: PaymentMethod): string {
  return method === "CASH" ? "Naqd pul" : "Shotdan";
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}
