import { todayISO } from "./format";

export type PeriodMode = "day" | "week" | "month" | "year" | "range" | "all";

export interface PeriodValue {
  mode: PeriodMode;
  dateFrom: string;
  dateTo: string;
}

const UZ_MONTHS = [
  "Yanvar",
  "Fevral",
  "Mart",
  "Aprel",
  "May",
  "Iyun",
  "Iyul",
  "Avgust",
  "Sentabr",
  "Oktabr",
  "Noyabr",
  "Dekabr",
];

function parseUTC(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

function fmtUTC(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getIsoWeekBounds(anchorIso: string): [string, string] {
  const dt = parseUTC(anchorIso);
  const dow = dt.getUTCDay() || 7;
  const mon = new Date(dt.getTime());
  mon.setUTCDate(dt.getUTCDate() - (dow - 1));
  const sun = new Date(mon.getTime());
  sun.setUTCDate(mon.getUTCDate() + 6);
  return [fmtUTC(mon), fmtUTC(sun)];
}

export function getMonthBounds(ymOrIso: string): [string, string] {
  const [yStr, mStr] = ymOrIso.split("-");
  const y = Number(yStr) || new Date().getFullYear();
  const m = Number(mStr) || 1;
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  return [fmtUTC(first), fmtUTC(last)];
}

export function getYearBounds(yearOrIso: string | number): [string, string] {
  const y = typeof yearOrIso === "number" ? yearOrIso : Number(String(yearOrIso).slice(0, 4)) || new Date().getFullYear();
  return [`${y}-01-01`, `${y}-12-31`];
}

export function buildPeriod(mode: PeriodMode, anchorIso: string = todayISO()): PeriodValue {
  if (mode === "all") return { mode: "all", dateFrom: "", dateTo: "" };
  if (mode === "day") return { mode: "day", dateFrom: anchorIso, dateTo: anchorIso };
  if (mode === "week") {
    const [dateFrom, dateTo] = getIsoWeekBounds(anchorIso);
    return { mode: "week", dateFrom, dateTo };
  }
  if (mode === "month") {
    const [dateFrom, dateTo] = getMonthBounds(anchorIso);
    return { mode: "month", dateFrom, dateTo };
  }
  if (mode === "year") {
    const [dateFrom, dateTo] = getYearBounds(anchorIso);
    return { mode: "year", dateFrom, dateTo };
  }
  return { mode: "range", dateFrom: anchorIso, dateTo: anchorIso };
}

export function shiftPeriod(val: PeriodValue, delta: number, fallback: string = todayISO()): PeriodValue {
  const anchor = val.dateFrom || val.dateTo || fallback;
  if (val.mode === "day") {
    const dt = parseUTC(anchor);
    dt.setUTCDate(dt.getUTCDate() + delta);
    const iso = fmtUTC(dt);
    return { mode: "day", dateFrom: iso, dateTo: iso };
  }
  if (val.mode === "week") {
    const dt = parseUTC(anchor);
    dt.setUTCDate(dt.getUTCDate() + delta * 7);
    const [dateFrom, dateTo] = getIsoWeekBounds(fmtUTC(dt));
    return { mode: "week", dateFrom, dateTo };
  }
  if (val.mode === "month") {
    const [rawY, rawM] = anchor.split("-").map(Number);
    const y = Number.isFinite(rawY) && rawY > 0 ? rawY : new Date().getFullYear();
    const m = Number.isFinite(rawM) && rawM >= 1 && rawM <= 12 ? rawM : new Date().getMonth() + 1;
    const target = new Date(Date.UTC(y, m - 1 + delta, 1));
    const [dateFrom, dateTo] = getMonthBounds(fmtUTC(target));
    return { mode: "month", dateFrom, dateTo };
  }
  if (val.mode === "year") {
    const y = (Number(anchor.slice(0, 4)) || new Date().getFullYear()) + delta;
    const [dateFrom, dateTo] = getYearBounds(y);
    return { mode: "year", dateFrom, dateTo };
  }
  return val;
}

function fmtShortDMY(iso: string): string {
  const [y, m, d] = iso.split("-");
  return d && m && y ? `${d}.${m}.${y}` : iso;
}

export function formatPeriodSummary(val: PeriodValue, today: string = todayISO()): string {
  if (val.mode === "all" || (!val.dateFrom && !val.dateTo)) return "Barcha davr";
  if (val.mode === "day" && val.dateFrom) {
    return val.dateFrom === today ? `Bugun (${fmtShortDMY(val.dateFrom)})` : `Kun: ${fmtShortDMY(val.dateFrom)}`;
  }
  if (val.mode === "week" && val.dateFrom && val.dateTo) {
    return `Hafta: ${val.dateFrom.slice(8, 10)}.${val.dateFrom.slice(5, 7)} – ${fmtShortDMY(val.dateTo)}`;
  }
  if (val.mode === "month" && val.dateFrom) {
    const [y, m] = val.dateFrom.split("-").map(Number);
    return `${UZ_MONTHS[(m || 1) - 1]} ${y}`;
  }
  if (val.mode === "year" && val.dateFrom) {
    return `${val.dateFrom.slice(0, 4)}-yil`;
  }
  if (val.dateFrom && val.dateTo) return `${fmtShortDMY(val.dateFrom)} – ${fmtShortDMY(val.dateTo)}`;
  if (val.dateFrom) return `${fmtShortDMY(val.dateFrom)} dan`;
  return `${fmtShortDMY(val.dateTo)} gacha`;
}

export function periodFileSuffix(val: PeriodValue, fallback: string = todayISO()): string {
  if (val.dateFrom && val.dateTo) {
    return val.dateFrom === val.dateTo ? val.dateFrom : `${val.dateFrom}_${val.dateTo}`;
  }
  if (val.dateFrom) return `from_${val.dateFrom}`;
  if (val.dateTo) return `to_${val.dateTo}`;
  return fallback;
}
