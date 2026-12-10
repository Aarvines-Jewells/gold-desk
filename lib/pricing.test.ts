import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_BANDS, bandForPurity, finenessForKarat, bandKeepPercent, bandPayoutPerGram, quoteItem, validateConfig,
  SUGGESTED_SLABS, configForFine, fineGrams, slabIndex, slabLabel,
  type RateConfig,
} from "./pricing.ts";

const cfg = (over: Partial<RateConfig> = {}): RateConfig => ({
  marketRate: 13215,
  global: { mode: "percent", value: 96 },
  bands: DEFAULT_BANDS.map((b) => ({ ...b })),
  ...over,
});
const withBand = (karat: number, patch: object) =>
  cfg({ bands: DEFAULT_BANDS.map((b) => (b.karat === karat ? { ...b, ...patch } : { ...b })) });

test("global percent rule sets every band", () => {
  const c = cfg();
  const k22 = c.bands.find((b) => b.karat === 22)!;
  assert.equal(bandPayoutPerGram(c, k22), 11623.28); // 13215 * 0.9162 * 0.96
  assert.equal(bandKeepPercent(c, k22), 4);
});

test("global tunch rule deducts points from purity", () => {
  const c = cfg({ global: { mode: "tunch", value: 10 } });
  const q = quoteItem(c, { netWeight: 20, purity: 80 });
  assert.equal(q.payout, 185010); // 20 g paid as 70%: the store-visit example
  assert.equal(q.marketValue, 211440);
});

test("a single band can override the global rule", () => {
  const c = withBand(18, { mode: "tunch", value: 3 });
  const k18 = c.bands.find((b) => b.karat === 18)!;
  assert.equal(bandPayoutPerGram(c, k18), 9509.51); // 13215 * (74.96 - 3)%
  const k22 = c.bands.find((b) => b.karat === 22)!;
  assert.equal(bandPayoutPerGram(c, k22), 11623.28); // untouched
});

test("fixed rate scales with tested purity inside the band", () => {
  const c = withBand(22, { mode: "fixed", value: 11000 });
  assert.equal(quoteItem(c, { netWeight: 10, purity: 91.62 }).payout, 110000);
  assert.equal(quoteItem(c, { netWeight: 10, purity: 93 }).payout, Math.round((10 * 11000 * 93) / 91.62));
});

test("tested purity is paid under the highest band at or below it", () => {
  const c = cfg();
  assert.equal(bandForPurity(c, 91.62).karat, 22);
  assert.equal(bandForPurity(c, 91.61).karat, 21);
  assert.equal(bandForPurity(c, 80).karat, 18);
  assert.equal(bandForPurity(c, 20).karat, 9); // below the lowest band
  assert.equal(bandForPurity(c, 100).karat, 24);
});

test("percent rule pays on actual purity, not the band floor", () => {
  const q = quoteItem(cfg(), { netWeight: 20, purity: 85 });
  assert.equal(q.payout, Math.round(20 * 13215 * 0.85 * 0.96));
});

test("payout rounds to the rupee", () => {
  const q = quoteItem(cfg(), { netWeight: 3.37, purity: 74.2 });
  assert.equal(Number.isInteger(q.payout), true);
});

test("bad inputs are rejected", () => {
  assert.throws(() => quoteItem(cfg(), { netWeight: 0, purity: 80 }));
  assert.throws(() => quoteItem(cfg(), { netWeight: 5, purity: 101 }));
  assert.throws(() => quoteItem(cfg({ marketRate: 0 }), { netWeight: 5, purity: 80 }));
});

test("config validation", () => {
  assert.equal(validateConfig(cfg()), null);
  assert.match(validateConfig(cfg({ marketRate: 0 }))!, /market rate/);
  assert.match(validateConfig(cfg({ global: { mode: "percent", value: 120 } }))!, /out of range/);
  assert.match(validateConfig(withBand(22, { mode: "fixed", value: 99999 }))!, /above the gold/);
  assert.match(validateConfig(withBand(22, { mode: "percent", value: null }))!, /enter a value/);
  const dup = cfg();
  dup.bands.push({ ...dup.bands[0] });
  assert.match(validateConfig(dup)!, /twice/);
});

test("gold content scales from 24K = 99.95%", () => {
  assert.equal(finenessForKarat(24), 99.95);
  assert.equal(finenessForKarat(23), 95.79);
  assert.equal(finenessForKarat(22), 91.62);
  assert.equal(finenessForKarat(18), 74.96);
});

test("brackets by pure gold in the visit", () => {
  const c = cfg({ marketRate: 12737, global: { mode: "percent", value: 95 }, slabs: SUGGESTED_SLABS });
  assert.equal(slabIndex(cfg(), 50), -1);
  const plain = cfg();
  assert.equal(configForFine(plain, 50), plain);
  assert.deepEqual([0, 4.999, 5, 9.999, 10, 20, 49.999, 50, 100, 5000].map((f) => slabIndex(c, f)), [0, 0, 1, 1, 2, 3, 3, 4, 5, 5]);
  assert.equal(slabLabel(c, 0), "Under 5 g");
  assert.equal(slabLabel(c, 2), "10 g to under 20 g");
  assert.equal(slabLabel(c, 5), "100 g and above");
  // 10 g at 72% is 7.2 g of pure gold: the 5 to 10 g bracket pays 91%.
  const fine = fineGrams([{ netWeight: 10, purity: 72 }]);
  assert.equal(fine, 7.2);
  const q = quoteItem(configForFine(c, fine), { netWeight: 10, purity: 72 });
  assert.deepEqual(q.rule, { mode: "percent", value: 91 });
  assert.equal(q.payout, Math.round(10 * 12737 * 0.72 * 0.91));
  // Two items are added together for the bracket.
  assert.equal(slabIndex(c, fineGrams([{ netWeight: 10, purity: 72 }, { netWeight: 5, purity: 91.62 }])), 2);
  // A purity with its own rule keeps it in every bracket.
  const own = { ...c, bands: c.bands.map((b) => (b.karat === 22 ? { ...b, mode: "percent" as const, value: 97 } : b)) };
  assert.deepEqual(quoteItem(configForFine(own, 1), { netWeight: 1, purity: 91.7 }).rule, { mode: "percent", value: 97 });
});

test("bracket validation", () => {
  assert.equal(validateConfig(cfg({ slabs: SUGGESTED_SLABS })), null);
  assert.match(validateConfig(cfg({ slabs: [{ from: 5, keep: 9 }] }))!, /start at 0/);
  assert.match(validateConfig(cfg({ slabs: [{ from: 0, keep: 10 }, { from: 0, keep: 9 }] }))!, /must start above/);
  assert.match(validateConfig(cfg({ slabs: [{ from: 0, keep: 101 }] }))!, /percentage/);
});
