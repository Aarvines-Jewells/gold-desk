/** Fine-gold mark-to-market and hedge cover. Pure. */

export function unhedgedGrams(inHand: number, inTransit: number, atRefinery: number, hedgedShort: number, hedgedLong: number): number {
  const stock = inHand + inTransit + atRefinery;
  return Math.round((stock - hedgedShort + hedgedLong) * 1000) / 1000;
}

export function mtmExposure(unhedgedG: number, liveRate: number, bookRate: number): { grams: number; liveValue: number; bookValue: number; mtm: number } {
  const grams = Math.round(unhedgedG * 1000) / 1000;
  const liveValue = Math.round(grams * liveRate);
  const bookValue = Math.round(grams * bookRate);
  return { grams, liveValue, bookValue, mtm: liveValue - bookValue };
}

export function hedgeCoverPct(stockG: number, hedgedG: number): number {
  if (stockG <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((hedgedG / stockG) * 1000) / 10));
}

export function parseBullionRate(raw: unknown): number | null {
  if (typeof raw === "number" && raw > 1000 && raw < 1_000_000) return raw;
  if (typeof raw === "string") {
    const n = Number(raw.replace(/,/g, ""));
    return n > 1000 && n < 1_000_000 ? n : null;
  }
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    return parseBullionRate(o.rate ?? o.price ?? o.gold ?? o.ibja ?? o.mcx);
  }
  return null;
}
