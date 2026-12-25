import test from "node:test";
import assert from "node:assert/strict";
import { calcRowUzs } from "../src/components/desk/ExcelSheetFrame";
import { loadDraft } from "../src/utils/drafts";
import { formatQty } from "../src/utils/format";
import { filterSelectOptions, sortRowsClient, toggleOrdering } from "../src/utils/tableHelpers";

test("tableHelpers: filter, ordering toggle, and client sort", () => {
  const opts = [
    { value: "1", label: "[Beton] Beton M350 (kub)", keywords: "m350" },
    { value: "2", label: "[Armatura] Armatura 14mm (t)", keywords: "14mm" },
    { value: "3", label: "[Sement] Sement M400 (qop)", keywords: "qop" },
  ];
  assert.deepEqual(filterSelectOptions(opts, "bet 350").map((o) => o.value), ["1"]);
  assert.deepEqual(filterSelectOptions(opts, "   ").length, 3);
  assert.deepEqual(filterSelectOptions(opts, "yogoch"), []);

  let ord = "";
  ord = toggleOrdering(ord, "amount");
  assert.equal(ord, "amount");
  ord = toggleOrdering(ord, "amount");
  assert.equal(ord, "-amount");
  ord = toggleOrdering(ord, "amount");
  assert.equal(ord, "");

  const rows = [
    { name: "Zafar", sum: 300 },
    { name: "Alisher", sum: 1200 },
    { name: "Bobur", sum: 50 },
  ];
  const sortedNum = sortRowsClient(rows, "-sum", { sum: (r) => r.sum, name: (r) => r.name });
  assert.deepEqual(sortedNum.map((r) => r.name), ["Alisher", "Zafar", "Bobur"]);
  const sortedName = sortRowsClient(rows, "name", { sum: (r) => r.sum, name: (r) => r.name });
  assert.deepEqual(sortedName.map((r) => r.name), ["Alisher", "Bobur", "Zafar"]);
});

test("formatQty keeps 3 decimals, calcRowUzs avoids pre-rounding, and loadDraft rejects arrays", () => {
  assert.equal(formatQty("0.004"), "0.004");
  assert.equal(formatQty("1.255"), "1.255");
  assert.equal(formatQty("1250"), "1 250");
  assert.equal(calcRowUzs("1000", "1.23", "USD", "12850.55"), 15806176.5);

  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  store.set("qurilish_erp_draft_v1_bad", "[1,2,3]");
  assert.deepEqual(loadDraft("bad", { a: 1 }), { value: { a: 1 }, restored: false });
});
