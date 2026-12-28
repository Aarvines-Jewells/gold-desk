import assert from "node:assert/strict";
import { test } from "node:test";
import { floatState, insuranceAlert, nextTransferStatus, receiveVariance, topupAmount } from "./treasury-rules.ts";

test("float state flags low, high and negative cash", () => {
  assert.equal(floatState(80_000, 50_000, 200_000), "ok");
  assert.equal(floatState(10_000, 50_000, 200_000), "low");
  assert.equal(floatState(250_000, 50_000, 200_000), "high");
  assert.equal(floatState(-1, 50_000, 200_000), "negative");
  assert.ok(topupAmount(10_000, 50_000, 200_000) > 0);
});

test("transfer lifecycle and insurance cap", () => {
  assert.equal(nextTransferStatus("draft"), "dispatched");
  assert.equal(nextTransferStatus("received"), null);
  assert.equal(insuranceAlert(6_000_000, 5_000_000), true);
  assert.equal(insuranceAlert(1_000_000, 5_000_000), false);
  assert.equal(receiveVariance(100, 100), false);
  assert.equal(receiveVariance(10, 9.9, 0.05), true);
});
