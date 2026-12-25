import test from "node:test";
import assert from "node:assert/strict";
import { parseErrorPayload } from "../src/utils/errorHelpers";

test("parseErrorPayload handles DRF fields, detail, HTML, and fallback", () => {
  assert.equal(parseErrorPayload({ detail: "Ruxsat yo'q" }), "Ruxsat yo'q");
  assert.equal(parseErrorPayload({ category: "Kategoriya topilmadi." }), "Kategoriya topilmadi.");
  assert.equal(parseErrorPayload({ quantity: ["Miqdor 0 dan katta bo'lishi kerak."] }), "Miqdor 0 dan katta bo'lishi kerak.");
  assert.equal(
    parseErrorPayload("<!doctype html><html><body>502 Bad Gateway</body></html>", 502),
    "Server xatosi (502). Backend serverni qayta ishga tushirib ko'ring."
  );
  assert.equal(parseErrorPayload("Oddiy xato matni"), "Oddiy xato matni");
  assert.equal(parseErrorPayload("", 502), "Server xatosi (502). Qayta urinib ko'ring.");
  assert.equal(parseErrorPayload(null), "Xatolik yuz berdi. Qayta urinib ko'ring.");
});
