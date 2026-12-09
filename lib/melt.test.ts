import assert from "node:assert/strict";
import { test } from "node:test";
import { averagePurity, changePercent, stageTotals } from "./melt.ts";

test("compares an XRF estimate with the melt result", () => {
  const est = stageTotals([{ net_weight: 10, purity: 72 }], 87121);
  const fin = stageTotals([{ net_weight: 9.5, purity: 69 }], 79316);
  assert.equal(est.fine.toFixed(3), "7.200");
  assert.equal(fin.fine.toFixed(3), "6.555");
  assert.equal(changePercent(est.weight, fin.weight).toFixed(2), "-5.00");
  assert.equal(changePercent(est.fine, fin.fine).toFixed(2), "-8.96");
  assert.equal(fin.payout - est.payout, -7805);
});

test("averages purity by weight across several pieces", () => {
  const t = stageTotals([{ net_weight: 10, purity: 90 }, { net_weight: 30, purity: 70 }], 0);
  assert.equal(averagePurity(t), 75);
  assert.equal(changePercent(0, 5), 0);
});
