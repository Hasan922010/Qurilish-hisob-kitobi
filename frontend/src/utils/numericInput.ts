export type NumericInputMode = "currency" | "rate" | "quantity" | "factor" | "integer" | "year" | "phone";

interface ModeSpec {
  allowDecimal: boolean;
  maxDecimals: number;
  maxIntDigits: number;
  groupThousands: boolean;
  inputMode: "decimal" | "numeric" | "tel";
}

export const NUMERIC_MODE_SPECS: Record<NumericInputMode, ModeSpec> = {
  currency: {
    allowDecimal: true,
    maxDecimals: 2,
    maxIntDigits: 16,
    groupThousands: true,
    inputMode: "decimal",
  },
  rate: {
    allowDecimal: true,
    maxDecimals: 2,
    maxIntDigits: 16,
    groupThousands: true,
    inputMode: "decimal",
  },
  quantity: {
    allowDecimal: true,
    maxDecimals: 3,
    maxIntDigits: 16,
    groupThousands: true,
    inputMode: "decimal",
  },
  factor: {
    allowDecimal: true,
    maxDecimals: 6,
    maxIntDigits: 10,
    groupThousands: false,
    inputMode: "decimal",
  },
  integer: {
    allowDecimal: false,
    maxDecimals: 0,
    maxIntDigits: 9,
    groupThousands: true,
    inputMode: "numeric",
  },
  year: {
    allowDecimal: false,
    maxDecimals: 0,
    maxIntDigits: 4,
    groupThousands: false,
    inputMode: "numeric",
  },
  phone: {
    allowDecimal: false,
    maxDecimals: 0,
    maxIntDigits: 12,
    groupThousands: false,
    inputMode: "tel",
  },
};

function groupWithSpaces(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export function formatUzPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "+") return "";

  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";

  // Allow smooth typing of "9" / "99" before deciding whether user is typing "998..." or a local code like "99..."
  if (!digits.startsWith("998") && "998".startsWith(digits)) {
    return digits;
  }

  const normalizedDigits = digits.startsWith("998")
    ? digits.slice(0, 12)
    : `998${digits}`.slice(0, 12);

  const country = normalizedDigits.slice(0, 3);
  const op = normalizedDigits.slice(3, 5);
  const p1 = normalizedDigits.slice(5, 8);
  const p2 = normalizedDigits.slice(8, 10);
  const p3 = normalizedDigits.slice(10, 12);

  let out = `+${country}`;
  if (op) out += ` ${op}`;
  if (p1) out += ` ${p1}`;
  if (p2) out += ` ${p2}`;
  if (p3) out += ` ${p3}`;
  return out;
}

export function normalizeNumericInput(raw: string, mode: NumericInputMode): string {
  if (mode === "phone") {
    return formatUzPhone(raw);
  }

  const spec = NUMERIC_MODE_SPECS[mode];
  if (!spec.allowDecimal) {
    const digits = raw.replace(/\D/g, "");
    if (!digits) return "";
    if (mode === "year") {
      return digits.slice(0, spec.maxIntDigits);
    }
    const stripped = digits.replace(/^0+(?=\d)/, "");
    return stripped.slice(0, spec.maxIntDigits);
  }

  // Keep only digits, dots, and commas
  let cleaned = raw.replace(/[^0-9.,]/g, "");
  if (!cleaned) return "";

  const dotCount = (cleaned.match(/\./g) || []).length;
  const commaCount = (cleaned.match(/,/g) || []).length;

  if (dotCount > 0 && commaCount > 0) {
    // Whichever separator appears last is treated as the decimal separator
    const lastDot = cleaned.lastIndexOf(".");
    const lastComma = cleaned.lastIndexOf(",");
    if (lastComma > lastDot) {
      cleaned = cleaned.replace(/\./g, "").replace(",", ".");
      // If multiple commas existed before lastComma, keep only the final one as decimal
      const last = cleaned.lastIndexOf(".");
      cleaned = cleaned.slice(0, last).replace(/[.,]/g, "") + cleaned.slice(last);
    } else {
      cleaned = cleaned.replace(/,/g, "");
      const last = cleaned.lastIndexOf(".");
      cleaned = cleaned.slice(0, last).replace(/\./g, "") + cleaned.slice(last);
    }
  } else if (commaCount > 1) {
    // Multiple commas like "1,250,000" -> thousands separators
    cleaned = cleaned.replace(/,/g, "");
  } else if (commaCount === 1) {
    const [before, after] = cleaned.split(",");
    // A single comma followed by 3 digits is treated as a thousands separator except for conversion factors or 0,xxx decimals
    if (mode !== "factor" && before !== "0" && before.length >= 1 && before.length <= 3 && after.length === 3) {
      cleaned = before + after;
    } else {
      cleaned = `${before}.${after}`;
    }
  } else if (dotCount > 1) {
    const parts = cleaned.split(".");
    const looksLikeThousandsDots =
      parts[0].length >= 1 &&
      parts[0].length <= 3 &&
      parts.slice(1).every((p) => p.length === 3);
    if (looksLikeThousandsDots) {
      cleaned = parts.join("");
    } else {
      cleaned = `${parts[0]}.${parts.slice(1).join("")}`;
    }
  }

  const hasDot = cleaned.includes(".");
  const [rawInt = "", rawFrac = ""] = cleaned.split(".");

  let intPart = rawInt.replace(/^0+(?=\d)/, "");
  if (!intPart && hasDot) {
    intPart = "0";
  }
  intPart = intPart.slice(0, spec.maxIntDigits);

  if (!hasDot) {
    return intPart;
  }

  const fracPart = rawFrac.slice(0, spec.maxDecimals);
  return `${intPart}.${fracPart}`;
}

export function formatNumericDisplay(canonical: string, mode: NumericInputMode): string {
  if (!canonical) return "";
  if (mode === "phone") {
    return formatUzPhone(canonical);
  }

  const normalized = normalizeNumericInput(canonical, mode);
  if (!normalized) return "";

  const spec = NUMERIC_MODE_SPECS[mode];
  if (!spec.groupThousands) {
    return normalized;
  }

  const hasDot = normalized.includes(".");
  const [intPart, fracPart = ""] = normalized.split(".");
  const groupedInt = groupWithSpaces(intPart);
  return hasDot ? `${groupedInt}.${fracPart}` : groupedInt;
}

export function isSignificantChar(ch: string, mode: NumericInputMode): boolean {
  if (mode === "phone" || !NUMERIC_MODE_SPECS[mode].allowDecimal) {
    return ch >= "0" && ch <= "9";
  }
  return (ch >= "0" && ch <= "9") || ch === "." || ch === ",";
}

export function countSignificantBeforeCaret(
  text: string,
  caret: number,
  mode: NumericInputMode
): number {
  let count = 0;
  const limit = Math.max(0, Math.min(caret, text.length));
  for (let i = 0; i < limit; i++) {
    if (isSignificantChar(text[i], mode)) {
      count += 1;
    }
  }
  return count;
}

export function findCaretFromSignificantCount(
  formatted: string,
  targetCount: number,
  mode: NumericInputMode
): number {
  if (targetCount <= 0) {
    // For formatted phones starting with "+", place caret before first digit if targetCount === 0
    return 0;
  }
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (isSignificantChar(formatted[i], mode)) {
      seen += 1;
      if (seen === targetCount) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}
