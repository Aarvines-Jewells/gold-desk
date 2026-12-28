import assert from "node:assert/strict";
import { test } from "node:test";
import { calibrationAlert, staleRateAlert, unhedgedAlert } from "./alerts-rules.ts";
import { hedgeCoverPct, mtmExposure, parseBullionRate, unhedgedGrams } from "./hedge-rules.ts";
import { incentivePayout, meltAccuracy, referralCommission, routePincode } from "./ops-rules.ts";
import { cashDispatchLines, cashReceiptLines, topupLines } from "./ledger.ts";
import { entryProblem } from "./ledger.ts";
import { isSoftHint, strongMatch } from "./compliance-rules.ts";

test("stale rates and calibration windows raise alerts", () => {
  assert.equal(staleRateAlert("GGN", 10), null);
  assert.ok(staleRateAlert("GGN", 30));
  assert.equal(calibrationAlert("Scale", 40), null);
  assert.equal(calibrationAlert("Scale", 7)?.severity, "alert");
  assert.ok(unhedgedAlert(300, 0, 7000));
});

test("unhedged grams and MTM", () => {
  assert.equal(unhedgedGrams(100, 20, 10, 50, 0), 80);
  assert.equal(mtmExposure(10, 8000, 7000).mtm, 10000);
  assert.equal(hedgeCoverPct(100, 25), 25);
  assert.equal(parseBullionRate({ rate: "7,250.50" }), 7250.5);
});

test("incentives, routing and commission", () => {
  assert.equal(incentivePayout(120, 100, 10).amount, 200);
  assert.ok(meltAccuracy(100, 95) < 100);
  assert.equal(routePincode("122001", [{ pincode: "122001", storeId: 2 }], 1), 2);
  assert.equal(referralCommission(100_000, 50), 500);
});

test("treasury journals balance", () => {
  assert.equal(entryProblem(topupLines(1, "GGN", 1000)), null);
  assert.equal(entryProblem(cashDispatchLines(1, "GGN", 500)), null);
  assert.equal(entryProblem(cashReceiptLines(1, "GGN", 2, "DEL", 500)), null);
});

test("name and date of birth alone is a soft hint", () => {
  assert.equal(isSoftHint(["name-dob"]), true);
  assert.equal(strongMatch(["name-dob"]), false);
  assert.equal(strongMatch(["name-dob", "phone"]), true);
});
