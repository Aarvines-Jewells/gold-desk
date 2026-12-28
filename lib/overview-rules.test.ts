import assert from "node:assert/strict";
import { test } from "node:test";
import { cac, conversionRate, cpl, meltOutlier, perGram, yesterdayOf } from "./overview-rules.ts";

test("command center ratios and yesterday date", () => {
  assert.equal(yesterdayOf("2026-12-01"), "2026-11-30");
  assert.equal(conversionRate(2, 8), 25);
  assert.equal(conversionRate(1, 0), 0);
  assert.equal(perGram(1500, 10), 150);
  assert.equal(cpl(4000, 8), 500);
  assert.equal(cac(4000, 2), 2000);
  assert.equal(meltOutlier(100, 90), true);
  assert.equal(meltOutlier(100, 97), false);
});
