import test from "node:test";
import assert from "node:assert/strict";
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
