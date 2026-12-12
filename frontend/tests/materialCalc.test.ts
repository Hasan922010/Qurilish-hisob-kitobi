import test from "node:test";
import assert from "node:assert/strict";
import {
  calcBidirectionalFromMaterial,
  calcCubicFromDimsMm,
  calcCustomMaterialFormula,
  calcRebarMetersPerTon,
  calcRebarTon,
  calcTonFromKg,
  convertBetweenInputUnits,
  convertInputQtyToBase,
  getAvailableInputUnits,
  getCalculatorInputUnits,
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

  assert.ok(getCalculatorInputUnits(rebarMat).some((u) => u.unit === "kg"));
  const revFromKg = calcBidirectionalFromMaterial(rebarMat, "kg", 1000);
  assert.ok(revFromKg);
  assert.equal(revFromKg.weightTon, 1);
  assert.equal(revFromKg.lengthM, 633);
  assert.equal(revFromKg.pieces, 52.75);

  // Plita (base unit dona + standard_length_m=4.8) allows entering in metr as well
  const plitaMat = {
    unit: "dona",
    secondary_unit: "tonna",
    secondary_per_unit: "1.650000",
    standard_length_m: "4.800",
  };
  assert.deepEqual(
    getAvailableInputUnits(plitaMat).map((u) => u.unit),
    ["dona", "tonna", "metr"]
  );
  assert.deepEqual(convertInputQtyToBase(plitaMat, "metr", 48), {
    baseQty: 10,
    secondaryQty: 16.5,
  });

  // Non-standard steel sheet: 2500 x 1250 x 4 mm * 7850 kg/m3 = 0.0125 m3 = 98.125 kg per sheet
  const sheet = calcCustomMaterialFormula({
    shape: "box",
    lengthMm: 2500,
    widthMm: 1250,
    thicknessMm: 4,
    densityKgM3: 7850,
    count: 10,
  });
  assert.ok(sheet);
  assert.equal(sheet.unitVolumeM3, 0.0125);
  assert.equal(sheet.totalVolumeM3, 0.125);
  assert.equal(sheet.totalWeightKg, 981.25);
  assert.equal(sheet.totalWeightTon, 0.98125);
});
