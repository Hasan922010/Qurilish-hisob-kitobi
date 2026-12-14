export type SmartCalcMode = "cubic" | "weight" | "rebar";

/** Detect calculator mode cleanly from material category code or name. */
export function inferSmartCalcMode(categoryCode: string, name: string): SmartCalcMode {
  const n = name.toLowerCase();
  const c = categoryCode.toUpperCase();
  if (c === "TEMIR" || /armatur|truba|ugolnik|ugalok|shveller|dvutavr|balka|polosa|katanka|kvadrat|\blist\b|\bd\d{1,2}\b/.test(n)) return "rebar";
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
    } else if (
      mat.unit.toLowerCase() === "dona" &&
      !options.some((o) => o.unit.toLowerCase() === "metr")
    ) {
      options.push({ unit: "metr", label: "metr", factorToBase: 1 / stdLen });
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

export interface DensityPreset {
  code: string;
  name: string;
  densityKgM3: number;
}

export const MATERIAL_DENSITIES: DensityPreset[] = [
  { code: "STEEL", name: "Po'lat / Armatura / Profil truba", densityKgM3: 7850 },
  { code: "CONCRETE", name: "Beton (og'ir M150-M400)", densityKgM3: 2400 },
  { code: "BRICK", name: "Qizil g'isht (keramik)", densityKgM3: 1800 },
  { code: "GAZOBLOK", name: "Gazoblok (avtoklav)", densityKgM3: 600 },
  { code: "TIMBER", name: "Taxta (qarag'ay / quruq)", densityKgM3: 550 },
  { code: "ALUMINIUM", name: "Alyuminiy", densityKgM3: 2700 },
  { code: "GLASS", name: "Shisha", densityKgM3: 2500 },
];

export interface BidirectionalCalcResult {
  baseUnit: string;
  baseQuantity: number;
  secondaryUnit: string | null;
  secondaryQuantity: number | null;
  weightKg: number | null;
  weightTon: number | null;
  lengthM: number | null;
  volumeM3: number | null;
  pieces: number | null;
}

/** Return all bidirectional calculator input units (including kg/tonna/metr/dona where derivable). */
export function getCalculatorInputUnits(mat?: MaterialUnitLike): InputUnitOption[] {
  if (!mat) return [];
  const opts = getAvailableInputUnits(mat);
  const hasUnit = (u: string) => opts.some((o) => o.unit.toLowerCase() === u.toLowerCase());
  const uLow = mat.unit.toLowerCase();
  const sLow = (mat.secondary_unit || "").trim().toLowerCase();
  const sFactor = Number(mat.secondary_per_unit || 0);
  const stdLen = Number(mat.standard_length_m || 0);

  if (!hasUnit("kg")) {
    if (uLow === "tonna") opts.push({ unit: "kg", label: "kg", factorToBase: 0.001 });
    else if (sLow === "tonna" && sFactor > 0) opts.push({ unit: "kg", label: "kg", factorToBase: 0.001 / sFactor });
  }
  if (!hasUnit("tonna") && sLow === "kg" && sFactor > 0) {
    opts.push({ unit: "tonna", label: "tonna", factorToBase: 1000 / sFactor });
  }
  if (!hasUnit("metr") && uLow === "dona" && stdLen > 0) {
    opts.push({ unit: "metr", label: "metr", factorToBase: 1 / stdLen });
  }
  return opts;
}

/** Compute weight (kg/ton), length (m), volume (m3), and piece count from a Material and input unit. */
export function calcBidirectionalFromMaterial(
  mat: MaterialUnitLike | undefined,
  inputUnit: string,
  inputQty: number
): BidirectionalCalcResult | null {
  if (!mat || !(inputQty > 0)) return null;
  const opts = getCalculatorInputUnits(mat);
  const chosen = opts.find((o) => o.unit.toLowerCase() === (inputUnit || mat.unit).toLowerCase()) ?? opts[0];
  if (!chosen) return null;

  const uLow = mat.unit.toLowerCase();
  const secUnit = (mat.secondary_unit || "").trim();
  const sLow = secUnit.toLowerCase();
  const sFactor = Number(mat.secondary_per_unit || 0);
  const stdLen = Number(mat.standard_length_m || 0);

  const baseQty = inputQty * chosen.factorToBase;
  const secQty = secUnit && sFactor > 0 ? baseQty * sFactor : null;

  let weightTon: number | null = null;
  let weightKg: number | null = null;
  if (uLow === "tonna") weightTon = baseQty;
  else if (sLow === "tonna" && secQty !== null) weightTon = secQty;
  else if (uLow === "kg") weightKg = baseQty;
  else if (sLow === "kg" && secQty !== null) weightKg = secQty;

  if (weightTon !== null && weightKg === null) weightKg = weightTon * 1000;
  else if (weightKg !== null && weightTon === null) weightTon = weightKg / 1000;

  let lengthM: number | null = null;
  if (uLow === "metr") lengthM = baseQty;
  else if (sLow === "metr" && secQty !== null) lengthM = secQty;
  else if (uLow === "dona" && stdLen > 0) lengthM = baseQty * stdLen;

  let pieces: number | null = null;
  if (uLow === "dona") pieces = baseQty;
  else if (lengthM !== null && stdLen > 0) pieces = lengthM / stdLen;

  let volumeM3: number | null = null;
  if (uLow === "kub" || uLow === "m3" || uLow === "m³") volumeM3 = baseQty;
  else if ((sLow === "kub" || sLow === "m3" || sLow === "m³") && secQty !== null) volumeM3 = secQty;

  return {
    baseUnit: mat.unit,
    baseQuantity: round6(baseQty),
    secondaryUnit: secUnit || null,
    secondaryQuantity: secQty !== null ? round6(secQty) : null,
    weightKg: weightKg !== null ? Math.round(weightKg * 100) / 100 : null,
    weightTon: weightTon !== null ? round6(weightTon) : null,
    lengthM: lengthM !== null ? Math.round(lengthM * 100) / 100 : null,
    volumeM3: volumeM3 !== null ? round6(volumeM3) : null,
    pieces: pieces !== null ? Math.round(pieces * 100) / 100 : null,
  };
}

export interface CustomFormulaInput {
  shape: "box" | "tube";
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  wallMm?: number;
  densityKgM3: number;
  count: number;
}

export interface CustomFormulaResult {
  unitVolumeM3: number;
  totalVolumeM3: number;
  unitWeightKg: number;
  totalWeightKg: number;
  totalWeightTon: number;
  totalLengthM: number;
}

/** Calculate non-standard sheet/timber/profile volume & weight using Og'irlik = Hajm * Zichlik. */
export function calcCustomMaterialFormula(input: CustomFormulaInput): CustomFormulaResult | null {
  const { shape, lengthMm, widthMm, thicknessMm, wallMm = 0, densityKgM3, count } = input;
  if (!(lengthMm > 0 && widthMm > 0 && thicknessMm > 0 && densityKgM3 > 0 && count > 0)) return null;

  const lenM = lengthMm / 1000;
  let unitVolumeM3 = 0;
  if (shape === "tube") {
    if (!(wallMm > 0 && wallMm * 2 < Math.min(widthMm, thicknessMm))) return null;
    const areaMm2 = 2 * (widthMm + thicknessMm) * wallMm - 4 * wallMm * wallMm;
    unitVolumeM3 = (areaMm2 / 1_000_000) * lenM;
  } else {
    unitVolumeM3 = (lengthMm * widthMm * thicknessMm) / 1_000_000_000;
  }

  const totalVolumeM3 = unitVolumeM3 * count;
  const unitWeightKg = unitVolumeM3 * densityKgM3;
  const totalWeightKg = totalVolumeM3 * densityKgM3;
  return {
    unitVolumeM3: round6(unitVolumeM3),
    totalVolumeM3: round6(totalVolumeM3),
    unitWeightKg: round6(unitWeightKg),
    totalWeightKg: Math.round(totalWeightKg * 100) / 100,
    totalWeightTon: round6(totalWeightKg / 1000),
    totalLengthM: Math.round(lenM * count * 100) / 100,
  };
}
