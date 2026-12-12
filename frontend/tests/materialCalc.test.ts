import test from "node:test";
import assert from "node:assert/strict";
import {
  calcCubicFromDimsMm,
  calcRebarMetersPerTon,
  calcRebarTon,
  calcTonFromKg,
  convertBetweenInputUnits,
  convertInputQtyToBase,
  getAvailableInputUnits,
  inferSmartCalcMode,
  parseSpecsHintFromName,
} from "../src/utils/materialCalc";

test("materialCalc: cubic, weight, rebar physics and name inference", () => {
  assert.equal(calcCubicFromDimsMm(250, 120, 65), 0.00195);
  assert.equal(calcCubicFromDimsMm(50, 150, 6000), 0.045);
  assert.equal(calcTonFromKg(50), 0.05);
  assert.equal(calcRebarTon(14, 1), 0.00121);
  assert.equal(calcRebarTon(12, 12), 0.010667);
  assert.equal(Math.round(calcRebarMetersPerTon(16)), 633);

  assert.equal(inferSmartCalcMode("TAXTA", "Qarag'ay taxta"), "cubic");
  assert.equal(inferSmartCalcMode("SEMENT", "Sement M400"), "weight");
  assert.equal(inferSmartCalcMode("TEMIR", "Armatura d14"), "rebar");

  assert.deepEqual(parseSpecsHintFromName("Taxta 50x150x6000 1-nav"), {
    dimsMm: [50, 150, 6000],
  });
  assert.deepEqual(parseSpecsHintFromName("Portlandsment M500 (50kg)"), { kg: 50 });
  assert.deepEqual(parseSpecsHintFromName("Armatura A500C d16 12m"), {
    diameterMm: 16,
    lengthM: 12,
  });

  const rebarMat = {
    unit: "tonna",
    secondary_unit: "metr",
    secondary_per_unit: "633.000000",
    standard_length_m: "12.000",
  };
  assert.deepEqual(
    getAvailableInputUnits(rebarMat).map((u) => u.unit),
    ["tonna", "metr", "dona (12m)"]
  );
  assert.deepEqual(convertInputQtyToBase(rebarMat, "dona (12m)", 100), {
    baseQty: 1.9,
    secondaryQty: 1200,
  });
  assert.deepEqual(convertInputQtyToBase(rebarMat, "metr", 633), {
    baseQty: 1,
    secondaryQty: 633,
  });
  assert.deepEqual(convertBetweenInputUnits(rebarMat, "dona (12m)", "metr", "10", "180000"), {
    quantity: "120",
    unitPrice: "15000",
  });
});
