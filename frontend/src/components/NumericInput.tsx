import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  NUMERIC_MODE_SPECS,
  countSignificantBeforeCaret,
  findCaretFromSignificantCount,
  formatNumericDisplay,
  normalizeNumericInput,
  type NumericInputMode,
} from "../utils/numericInput";

export interface NumericInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "type" | "value" | "onChange" | "min" | "max" | "inputMode"
  > {
  mode: NumericInputMode;
  value: string | number;
  onValueChange: (canonicalValue: string) => void;
  min?: number;
  max?: number;
}

export const NumericInput: React.FC<NumericInputProps> = ({
  mode,
  value,
  onValueChange,
  min,
  max,
  className = "",
  onBlur,
  onFocus,
  onKeyDown,
  id,
  name,
  ...rest
}) => {
  const autoId = useId();
  const safeAutoId = `num-${autoId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const focusSnapshotRef = useRef<string | null>(null);
  const [caretTick, setCaretTick] = useState(0);

  const canonicalValue = value === null || value === undefined ? "" : String(value);
  const displayValue = formatNumericDisplay(canonicalValue, mode);
  const spec = NUMERIC_MODE_SPECS[mode];

  // Enforce HTML5 min/max validity messages since type="text" doesn't validate numeric ranges natively
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (mode === "phone" || canonicalValue === "") {
      el.setCustomValidity("");
      return;
    }
    const num = Number(canonicalValue);
    if (Number.isNaN(num)) {
      el.setCustomValidity("To'g'ri raqam kiriting");
    } else if (min !== undefined && num < min) {
      el.setCustomValidity(`Qiymat kamida ${formatNumericDisplay(String(min), mode)} bo'lishi kerak`);
    } else if (max !== undefined && num > max) {
      el.setCustomValidity(`Qiymat ko'pi bilan ${formatNumericDisplay(String(max), mode)} bo'lishi kerak`);
    } else {
      el.setCustomValidity("");
    }
  }, [canonicalValue, min, max, mode]);

  // Restore caret synchronously before paint whenever formatting changes or an invalid char is rejected
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (pendingCaretRef.current === null || !el || document.activeElement !== el) {
      return;
    }
    const pos = Math.max(0, Math.min(pendingCaretRef.current, displayValue.length));
    el.setSelectionRange(pos, pos);
    pendingCaretRef.current = null;
  }, [displayValue, caretTick]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const caret = e.target.selectionStart ?? raw.length;

    const nextCanonical = normalizeNumericInput(raw, mode);
    const nextDisplay = formatNumericDisplay(nextCanonical, mode);

    let sigBefore = countSignificantBeforeCaret(raw, caret, mode);

    if (mode === "phone") {
      const rawDigits = raw.replace(/\D/g, "").length;
      const nextDigits = nextDisplay.replace(/\D/g, "").length;
      if (nextDigits > rawDigits) {
        sigBefore += nextDigits - rawDigits;
      }
    } else if (spec.allowDecimal) {
      const trimmedRaw = raw.trimStart();
      if ((trimmedRaw.startsWith(".") || trimmedRaw.startsWith(",")) && nextDisplay.startsWith("0.")) {
        sigBefore += 1;
      }
    }

    pendingCaretRef.current = findCaretFromSignificantCount(nextDisplay, sigBefore, mode);

    if (nextCanonical === canonicalValue && raw !== nextDisplay) {
      // Force layout effect to restore caret after React reverts rejected keystroke
      setCaretTick((t) => t + 1);
    }
    onValueChange(nextCanonical);
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    focusSnapshotRef.current = canonicalValue;
    e.currentTarget.select();
    onFocus?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "F2" && inputRef.current) {
      e.preventDefault();
      inputRef.current.select();
      return;
    }
    if (e.key === "Escape" && focusSnapshotRef.current !== null && focusSnapshotRef.current !== canonicalValue) {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation?.();
      onValueChange(focusSnapshotRef.current);
      requestAnimationFrame(() => inputRef.current?.select());
      return;
    }
    if (e.key === "Backspace" && inputRef.current) {
      const start = inputRef.current.selectionStart;
      const end = inputRef.current.selectionEnd;
      if (start !== null && start === end && start >= 2 && displayValue[start - 1] === " ") {
        e.preventDefault();
        const nextRaw = displayValue.slice(0, start - 2) + displayValue.slice(start);
        const sigBefore = countSignificantBeforeCaret(displayValue, start - 2, mode);
        const nextCanonical = normalizeNumericInput(nextRaw, mode);
        const nextDisplay = formatNumericDisplay(nextCanonical, mode);
        pendingCaretRef.current = findCaretFromSignificantCount(nextDisplay, sigBefore, mode);
        onValueChange(nextCanonical);
        if (nextCanonical === canonicalValue) {
          setCaretTick((t) => t + 1);
        }
        return;
      }
    }
    onKeyDown?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    focusSnapshotRef.current = null;
    if (spec.allowDecimal && canonicalValue.endsWith(".")) {
      onValueChange(canonicalValue.slice(0, -1));
    }
    onBlur?.(e);
  };

  const mergedClassName = className.includes("tabular-nums")
    ? className
    : `${className} tabular-nums`.trim();

  return (
    <input
      ref={inputRef}
      id={id ?? safeAutoId}
      name={name ?? safeAutoId}
      type="text"
      inputMode={spec.inputMode}
      autoComplete="off"
      value={displayValue}
      onChange={handleChange}
      onFocus={handleFocus}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      className={mergedClassName}
      {...rest}
    />
  );
};
