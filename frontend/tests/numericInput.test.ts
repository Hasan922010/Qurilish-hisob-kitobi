import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeNumericInput,
  formatNumericDisplay,
  countSignificantBeforeCaret,
  findCaretFromSignificantCount,
} from "../src/utils/numericInput.ts";

describe("numericInput utilities", () => {
  it("groups currency, rate, quantity, and integer with spaces", () => {
    assert.equal(formatNumericDisplay("1000000", "currency"), "1 000 000");
    assert.equal(formatNumericDisplay("1250000000", "currency"), "1 250 000 000");
    assert.equal(formatNumericDisplay("12850.5", "rate"), "12 850.5");
    assert.equal(formatNumericDisplay("1250.25", "quantity"), "1 250.25");
    assert.equal(formatNumericDisplay("1200", "integer"), "1 200");
  });

  it("handles trailing decimal point and comma-to-dot conversion", () => {
    assert.equal(normalizeNumericInput("1 000,", "currency"), "1000.");
    assert.equal(formatNumericDisplay("1000.", "currency"), "1 000.");
    assert.equal(normalizeNumericInput("1 250,5", "quantity"), "1250.5");
    assert.equal(formatNumericDisplay("1250.5", "quantity"), "1 250.5");
    assert.equal(normalizeNumericInput("100.129", "currency"), "100.12");
    assert.equal(normalizeNumericInput(".5", "quantity"), "0.5");
    assert.equal(normalizeNumericInput("0050", "currency"), "50");
    assert.equal(normalizeNumericInput("0.5", "currency"), "0.5");
  });

  it("sanitizes messy pasted values from Excel and Telegram", () => {
    assert.equal(normalizeNumericInput("1,250,000.50", "currency"), "1250000.50");
    assert.equal(normalizeNumericInput("1.250.000,50", "currency"), "1250000.50");
    assert.equal(normalizeNumericInput("500 000 so'm", "currency"), "500000");
    assert.equal(normalizeNumericInput("1,000", "currency"), "1000");
    assert.equal(normalizeNumericInput("25,500", "quantity"), "25500");
    assert.equal(normalizeNumericInput("0,001", "quantity"), "0.001");
    assert.equal(normalizeNumericInput("1,650", "factor"), "1.650");
    assert.equal(normalizeNumericInput("12 850,25 UZS", "rate"), "12850.25");
  });

  it("rejects decimals on integer mode and never groups year mode", () => {
    assert.equal(normalizeNumericInput("12.5", "integer"), "125");
    assert.equal(normalizeNumericInput("0012", "integer"), "12");
    assert.equal(normalizeNumericInput("20265", "year"), "2026");
    assert.equal(formatNumericDisplay("2026", "year"), "2026");
  });

  it("formats Uzbekistan phone numbers progressively and on paste", () => {
    assert.equal(normalizeNumericInput("", "phone"), "");
    assert.equal(normalizeNumericInput("9", "phone"), "9");
    assert.equal(normalizeNumericInput("99", "phone"), "99");
    assert.equal(normalizeNumericInput("998", "phone"), "+998");
    assert.equal(normalizeNumericInput("90", "phone"), "+998 90");
    assert.equal(normalizeNumericInput("901234567", "phone"), "+998 90 123 45 67");
    assert.equal(normalizeNumericInput("991234567", "phone"), "+998 99 123 45 67");
    assert.equal(normalizeNumericInput("+998 (90) 123-45-67", "phone"), "+998 90 123 45 67");
    assert.equal(normalizeNumericInput("998901234567899", "phone"), "+998 90 123 45 67");
  });

  it("preserves caret position across grouping changes", () => {
    const before = "1 5000 000";
    const sigCount = countSignificantBeforeCaret(before, 3, "currency");
    assert.equal(sigCount, 2);
    const formatted = formatNumericDisplay(normalizeNumericInput(before, "currency"), "currency");
    assert.equal(formatted, "15 000 000");
    const newCaret = findCaretFromSignificantCount(formatted, sigCount, "currency");
    assert.equal(formatted.slice(0, newCaret), "15");

    const before2 = "1 0500 000";
    const sigCount2 = countSignificantBeforeCaret(before2, 4, "currency");
    const formatted2 = formatNumericDisplay(normalizeNumericInput(before2, "currency"), "currency");
    assert.equal(formatted2, "10 500 000");
    const newCaret2 = findCaretFromSignificantCount(formatted2, sigCount2, "currency");
    assert.equal(formatted2.slice(0, newCaret2), "10 5");
  });
});
