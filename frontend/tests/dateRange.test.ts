import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPeriod,
  formatPeriodSummary,
  getIsoWeekBounds,
  getMonthBounds,
  getYearBounds,
  periodFileSuffix,
  shiftPeriod,
} from "../src/utils/dateRange";

test("dateRange computes ISO weeks (Mon-Sun), month ends (incl. leap year), and year bounds", () => {
  // Sunday 2026-12-13 belongs to Mon 2026-12-07 .. Sun 2026-12-13
  assert.deepEqual(getIsoWeekBounds("2026-12-13"), ["2026-12-07", "2026-12-13"]);
  // Leap year vs non-leap year February
  assert.deepEqual(getMonthBounds("2024-02-15"), ["2024-02-01", "2024-02-29"]);
  assert.deepEqual(getMonthBounds("2026-02-10"), ["2026-02-01", "2026-02-28"]);
  assert.deepEqual(getMonthBounds("2026-11"), ["2026-11-01", "2026-11-30"]);
  assert.deepEqual(getYearBounds("2026-06-15"), ["2026-01-01", "2026-12-31"]);
});

test("shiftPeriod steps cleanly across days, weeks, months, and years", () => {
  const day = buildPeriod("day", "2026-12-13");
  assert.equal(shiftPeriod(day, 1).dateFrom, "2026-12-14");
  assert.equal(shiftPeriod(day, -1).dateTo, "2026-12-12");

  const wk = buildPeriod("week", "2026-12-13");
  assert.equal(wk.dateFrom, "2026-12-07");
  assert.equal(wk.dateTo, "2026-12-13");
  const prevWk = shiftPeriod(wk, -1);
  assert.equal(prevWk.dateFrom, "2026-11-30");
  assert.equal(prevWk.dateTo, "2026-12-06");

  const mo = buildPeriod("month", "2026-01-15");
  const nextMo = shiftPeriod(mo, 1);
  assert.equal(nextMo.dateFrom, "2026-02-01");
  assert.equal(nextMo.dateTo, "2026-02-28");
  assert.equal(formatPeriodSummary(mo, "2026-01-15"), "Yanvar 2026");

  const yr = buildPeriod("year", "2026-06-01");
  assert.equal(shiftPeriod(yr, -1).dateFrom, "2025-01-01");
  assert.equal(periodFileSuffix(wk), "2026-12-07_2026-12-13");

  // Switching down from year containing today picks today as day/week anchor
  const today = "2026-12-13";
  assert.deepEqual(buildPeriod("day", today), { mode: "day", dateFrom: "2026-12-13", dateTo: "2026-12-13" });
});
