// Pure payout maths. No imports, so the same code runs on the server,
// in the owner's rate editor and in the public calculator.

export type GlobalMode = "percent" | "tunch";
export type BandMode = "inherit" | "percent" | "tunch" | "fixed";

export type Band = {
  karat: number;
  /** Gold content in percent, e.g. 91.6 for 22K. */
  fineness: number;
  mode: BandMode;
  /** percent: % of fine-gold value paid. tunch: points deducted. fixed: Rs per gram. */
  value: number | null;
  visible: boolean;
};

export type RateConfig = {
  /** 24K market rate in Rs per gram. */
  marketRate: number;
  global: { mode: GlobalMode; value: number };
  bands: Band[];
  /**
   * Brackets by the pure gold in one visit. When present they replace the rule for all purities:
   * the more pure gold the customer brings, the smaller the share kept. A purity with its own rule keeps it.
   */
  slabs?: Slab[];
};

export type Slab = {
  /** Smallest amount of pure gold in the visit, in grams, that this bracket applies to. */
  from: number;
  /** Share of the gold value kept, in percent. */
  keep: number;
};

/** The brackets agreed as a starting point: keep 10% on the smallest visits, down to 5% from 100 g. */
export const SUGGESTED_SLABS: Slab[] = [
  { from: 0, keep: 10 }, { from: 5, keep: 9 }, { from: 10, keep: 8 }, { from: 20, keep: 7 }, { from: 50, keep: 6 }, { from: 100, keep: 5 },
];

export const hasSlabs = (cfg: RateConfig) => (cfg.slabs?.length ?? 0) > 0;

/** Pure gold in a set of items, in grams, to the milligram. */
export const fineGrams = (items: { netWeight: number; purity: number }[]) =>
  Math.round(items.reduce((s, it) => s + (it.netWeight * it.purity) / 100, 0) * 1000) / 1000;

/** Position of the bracket that `fine` grams of pure gold falls in, or -1 when brackets are off. */
export function slabIndex(cfg: RateConfig, fine: number): number {
  const slabs = cfg.slabs ?? [];
  let found = -1;
  slabs.forEach((s, i) => { if (fine + 1e-9 >= s.from) found = i; });
  return slabs.length > 0 && found < 0 ? 0 : found;
}

/** The rates as they apply to one bracket: the rule for all purities becomes "pay 100 - keep percent". */
export function configForSlab(cfg: RateConfig, index: number): RateConfig {
  const slab = cfg.slabs?.[index];
  return slab ? { ...cfg, global: { mode: "percent", value: Math.round((100 - slab.keep) * 100) / 100 } } : cfg;
}

/** The rates for a visit with `fine` grams of pure gold. Without brackets this is the config itself. */
export const configForFine = (cfg: RateConfig, fine: number) => configForSlab(cfg, slabIndex(cfg, fine));

/** "10 g to under 20 g" */
export function slabLabel(cfg: RateConfig, index: number): string {
  const slabs = cfg.slabs ?? [], s = slabs[index], next = slabs[index + 1];
  if (!s) return "";
  return next ? (s.from === 0 ? `Under ${next.from} g` : `${s.from} g to under ${next.from} g`) : `${s.from} g and above`;
}

export type Rule = { mode: "percent" | "tunch" | "fixed"; value: number };

/** Gold content of 24K metal, in percent. Other karats scale from it: karat / 24 x 99.95. */
export const FINENESS_24K = 99.95;
export const finenessForKarat = (karat: number) => Math.round((karat / 24) * FINENESS_24K * 100) / 100;

export const DEFAULT_BANDS: Band[] = [24, 23, 22, 21, 20, 18, 17, 16, 14, 12, 10, 9].map((karat) => ({
  karat, fineness: finenessForKarat(karat), mode: "inherit" as const, value: null, visible: true,
}));

export function ruleFor(cfg: RateConfig, band: Band): Rule {
  if (band.mode === "inherit" || band.value === null) return { ...cfg.global };
  return { mode: band.mode, value: band.value };
}

/** Rs per gram paid for metal of `purity` percent under `rule`. */
function ratePerGram(marketRate: number, purity: number, rule: Rule, bandFineness: number): number {
  switch (rule.mode) {
    case "percent":
      return (marketRate * purity * rule.value) / 10000;
    case "tunch":
      return (marketRate * Math.max(purity - rule.value, 0)) / 100;
    case "fixed":
      // A fixed rate is quoted for the band's own fineness; scale to the tested purity.
      return bandFineness > 0 ? (rule.value * purity) / bandFineness : 0;
  }
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The published per-gram payout for a band, at the band's own fineness. */
export function bandPayoutPerGram(cfg: RateConfig, band: Band): number {
  return round2(ratePerGram(cfg.marketRate, band.fineness, ruleFor(cfg, band), band.fineness));
}

/** Share of the fine-gold value the buyer keeps for this band, in percent. */
export function bandKeepPercent(cfg: RateConfig, band: Band): number {
  const value = (cfg.marketRate * band.fineness) / 100;
  if (value <= 0) return 0;
  return round2((1 - bandPayoutPerGram(cfg, band) / value) * 100);
}

/** The band a tested purity is paid under: the highest band at or below it. */
export function bandForPurity(cfg: RateConfig, purity: number): Band {
  const sorted = [...cfg.bands].sort((a, b) => b.fineness - a.fineness);
  if (sorted.length === 0) throw new Error("No purity bands configured");
  return sorted.find((b) => b.fineness <= purity + 1e-9) ?? sorted[sorted.length - 1];
}

export type ItemQuote = {
  netWeight: number;
  purity: number;
  bandKarat: number;
  rule: Rule;
  marketRate: number;
  ratePerGram: number;
  /** Value of the fine gold at the market rate, Rs. */
  marketValue: number;
  /** Rs paid to the customer, rounded to the rupee. */
  payout: number;
};

export function quoteItem(cfg: RateConfig, item: { netWeight: number; purity: number }): ItemQuote {
  const { netWeight, purity } = item;
  if (!(netWeight > 0)) throw new Error("Net weight must be above zero");
  if (!(purity > 0 && purity <= 100)) throw new Error("Purity must be between 0 and 100");
  if (!(cfg.marketRate > 0)) throw new Error("Market rate is not set");
  const band = bandForPurity(cfg, purity);
  const rule = ruleFor(cfg, band);
  const perGram = ratePerGram(cfg.marketRate, purity, rule, band.fineness);
  return {
    netWeight,
    purity,
    bandKarat: band.karat,
    rule,
    marketRate: cfg.marketRate,
    ratePerGram: round2(perGram),
    marketValue: Math.round((netWeight * cfg.marketRate * purity) / 100),
    payout: Math.round(netWeight * perGram),
  };
}

export function describeRule(rule: Rule): string {
  switch (rule.mode) {
    case "percent":
      return `${rule.value}% of gold value`;
    case "tunch":
      return `purity minus ${rule.value}`;
    case "fixed":
      return `fixed Rs ${rule.value}/g`;
  }
}

/** Validates an owner-submitted config. Returns an error message or null. */
export function validateConfig(cfg: RateConfig): string | null {
  if (!(cfg.marketRate > 0) || cfg.marketRate > 1_000_000) return "Enter a valid 24K market rate";
  if (cfg.global.mode !== "percent" && cfg.global.mode !== "tunch") return "Invalid global rule";
  const g = cfg.global.value;
  if (!(g >= 0) || (cfg.global.mode === "percent" && g > 100) || (cfg.global.mode === "tunch" && g > 30))
    return "Global rule value is out of range";
  if (cfg.slabs && cfg.slabs.length > 0) {
    if (cfg.slabs.length > 12) return "Use at most 12 brackets";
    if (cfg.slabs[0].from !== 0) return "The first bracket must start at 0 g";
    for (let i = 0; i < cfg.slabs.length; i++) {
      const s = cfg.slabs[i];
      if (!(s.from >= 0) || !(s.keep >= 0 && s.keep <= 100)) return `Bracket ${i + 1}: enter the grams it starts at and a percentage from 0 to 100`;
      if (i > 0 && !(s.from > cfg.slabs[i - 1].from)) return `Bracket ${i + 1} must start above bracket ${i}`;
    }
  }
  if (cfg.bands.length === 0) return "Add at least one purity";
  const seen = new Set<number>();
  for (const b of cfg.bands) {
    if (!(b.karat > 0 && b.karat <= 24)) return "Karat must be between 1 and 24";
    if (seen.has(b.karat)) return `${b.karat}K is listed twice`;
    seen.add(b.karat);
    if (!(b.fineness > 0 && b.fineness <= 100)) return `${b.karat}K: fineness must be between 0 and 100`;
    if (b.mode !== "inherit") {
      if (b.value === null || !(b.value >= 0)) return `${b.karat}K: enter a value`;
      if (b.mode === "percent" && b.value > 100) return `${b.karat}K: percent cannot exceed 100`;
      if (b.mode === "tunch" && b.value >= b.fineness) return `${b.karat}K: deduction exceeds purity`;
    }
    // Paying more than the metal is worth is almost certainly a typo.
    if (bandPayoutPerGram(cfg, b) > (cfg.marketRate * b.fineness) / 100 + 0.01)
      return `${b.karat}K: payout is above the gold's market value`;
  }
  return null;
}
