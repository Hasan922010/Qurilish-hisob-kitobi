export type SmartCalcMode = "cubic" | "weight" | "rebar";

/** Detect calculator mode cleanly from material category code or name. */
export function inferSmartCalcMode(categoryCode: string, name: string): SmartCalcMode {
  const n = name.toLowerCase();
  const c = categoryCode.toUpperCase();
  if (c === "TEMIR" || /armatur|truba|ugalok|shveller|\bd\d{1,2}\b/.test(n)) return "rebar";
  if (c === "SEMENT" || /sement|qop|kg|kley|shpak|mix|sim|elektrod/.test(n)) return "weight";
  if (c === "GISHT" || c === "TAXTA" || c === "PLITA" || c === "QUM" || /kub|blok|gisht|taxta|plita|brus/.test(n)) {
    return "cubic";
  }
  return "weight";
}

function round6(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

/** Compute volume in m³ from dimensions in millimeters. */
export function calcCubicFromDimsMm(lenMm: number, widMm: number, hgtMm: number): number {
  if (!(lenMm > 0 && widMm > 0 && hgtMm > 0)) return 0;
  return round6((lenMm * widMm * hgtMm) / 1_000_000_000);
}

/** Convert mass in kg to metric tons. */
export function calcTonFromKg(kg: number): number {
  if (!(kg > 0)) return 0;
  return round6(kg / 1000);
}

/** Steel rebar mass in metric tons using GOST formula (d² / 162 kg per meter). */
export function calcRebarTon(diameterMm: number, lengthMeters = 1): number {
  if (!(diameterMm > 0 && lengthMeters > 0)) return 0;
  const kgPerMeter = (diameterMm * diameterMm) / 162;
  return round6((kgPerMeter * lengthMeters) / 1000);
}

/** Meters of steel rebar per 1 metric ton (1000 / (d² / 162)). */
export function calcRebarMetersPerTon(diameterMm: number): number {
  if (!(diameterMm > 0)) return 0;
  const kgPerMeter = (diameterMm * diameterMm) / 162;
  return round6(1000 / kgPerMeter);
}

/** Extract dimensions ("50x150x6000"), weight ("50kg"), or diameter/length ("d14 12m") from material name. */
export function parseSpecsHintFromName(name: string): {
  dimsMm?: [number, number, number];
  kg?: number;
  diameterMm?: number;
  lengthM?: number;
} {
  const dimMatch = name.match(/(\d+(?:\.\d+)?)\s*[xх*×]\s*(\d+(?:\.\d+)?)\s*[xх*×]\s*(\d+(?:\.\d+)?)/i);
  if (dimMatch) {
    return {
      dimsMm: [Number(dimMatch[1]), Number(dimMatch[2]), Number(dimMatch[3])],
    };
  }
  const kgMatch = name.match(/(\d+(?:\.\d+)?)\s*kg\b/i);
  if (kgMatch) {
    return { kg: Number(kgMatch[1]) };
  }
  const diaMatch = name.match(/\b[dдø]\s*(\d{1,2})\b/i);
  const lenMatch = name.match(/(\d+(?:\.\d+)?)\s*(?:metr|m)\b/i);
  if (diaMatch) {
    return {
      diameterMm: Number(diaMatch[1]),
      ...(lenMatch ? { lengthM: Number(lenMatch[1]) } : {}),
    };
  }
  if (lenMatch) {
    return { lengthM: Number(lenMatch[1]) };
  }
  return {};
}

export interface InputUnitOption {
  unit: string;
  label: string;
  factorToBase: number;
}

export interface MaterialUnitLike {
  unit: string;
  secondary_unit?: string;
  secondary_per_unit?: string | number;
  standard_length_m?: string | number;
}

/** Return allowed input units for a material and exact conversion factor to its base unit. */
export function getAvailableInputUnits(mat?: MaterialUnitLike): InputUnitOption[] {
  if (!mat) return [];
  const options: InputUnitOption[] = [{ unit: mat.unit, label: mat.unit, factorToBase: 1 }];
  const secUnit = (mat.secondary_unit || "").trim();
  const secFactor = Number(mat.secondary_per_unit || 0);
  const stdLen = Number(mat.standard_length_m || 0);

  if (secUnit && secFactor > 0 && secUnit.toLowerCase() !== mat.unit.toLowerCase()) {
    options.push({ unit: secUnit, label: secUnit, factorToBase: 1 / secFactor });
  }

  if (stdLen > 0) {
    const pieceLabel = `dona (${Number(stdLen.toFixed(3))}m)`;
    if (mat.unit.toLowerCase() === "metr") {
      options.push({ unit: pieceLabel, label: pieceLabel, factorToBase: stdLen });
    } else if (secUnit.toLowerCase() === "metr" && secFactor > 0) {
      options.push({ unit: pieceLabel, label: pieceLabel, factorToBase: stdLen / secFactor });
    }
  }
  return options;
}

/** Compute live preview values for base quantity and secondary quantity from an input unit. */
export function convertInputQtyToBase(
  mat: MaterialUnitLike | undefined,
  inputUnit: string,
  inputQty: number
): { baseQty: number; secondaryQty: number | null } {
  if (!mat || !(inputQty > 0)) return { baseQty: 0, secondaryQty: null };
  const chosen = getAvailableInputUnits(mat).find((o) => o.unit === inputUnit) ?? {
    unit: mat.unit,
    factorToBase: 1,
  };
  const secUnit = (mat.secondary_unit || "").trim();
  const secFactor = Number(mat.secondary_per_unit || 0);
  const stdLen = Number(mat.standard_length_m || 0);

  if (chosen.unit === mat.unit) {
    const sec = secUnit && secFactor > 0 ? Math.round(inputQty * secFactor * 100) / 100 : null;
    return { baseQty: Math.round(inputQty * 100) / 100, secondaryQty: sec };
  }

  const baseQty = Math.round(inputQty * chosen.factorToBase * 100) / 100;
  if (secUnit && chosen.unit === secUnit) {
    return { baseQty, secondaryQty: Math.round(inputQty * 100) / 100 };
  }
  if (stdLen > 0 && secUnit.toLowerCase() === "metr") {
    return { baseQty, secondaryQty: Math.round(inputQty * stdLen * 100) / 100 };
  }
  if (secUnit && secFactor > 0) {
    return { baseQty, secondaryQty: Math.round(baseQty * secFactor * 100) / 100 };
  }
  return { baseQty, secondaryQty: null };
}

/** Convert quantity (and optional unit price) proportionally when switching between allowed input units. */
export function convertBetweenInputUnits(
  mat: MaterialUnitLike | undefined,
  prevUnit: string,
  nextUnit: string,
  qtyStr: string,
  priceStr = ""
): { quantity: string; unitPrice: string } {
  const opts = getAvailableInputUnits(mat);
  const prevFactor = opts.find((o) => o.unit === (prevUnit || mat?.unit))?.factorToBase ?? 1;
  const nextFactor = opts.find((o) => o.unit === nextUnit)?.factorToBase ?? 1;
  const curQ = Number(qtyStr || 0);
  const quantity =
    curQ > 0 ? String(Math.round(((curQ * prevFactor) / nextFactor) * 100) / 100) : qtyStr;
  const curP = Number(priceStr || 0);
  const unitPrice =
    priceStr !== "" && curP > 0
      ? String(Math.round(((curP / prevFactor) * nextFactor) * 100) / 100)
      : priceStr;
  return { quantity, unitPrice };
}
