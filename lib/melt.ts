/** Totals used to compare what was weighed at the counter with what came out of the melt. */
export type StageTotals = { weight: number; fine: number; payout: number };

export function stageTotals(items: { net_weight: number; purity: number }[], payout: number): StageTotals {
  const weight = items.reduce((s, it) => s + it.net_weight, 0);
  const fine = items.reduce((s, it) => s + (it.net_weight * it.purity) / 100, 0);
  return { weight, fine, payout };
}

/** Change from the estimate to the melt result, as a percentage. Negative means a loss. */
export const changePercent = (before: number, after: number) => (before > 0 ? ((after - before) / before) * 100 : 0);

/** Weighted average purity of a group of items, in percent. */
export const averagePurity = (t: StageTotals) => (t.weight > 0 ? (t.fine / t.weight) * 100 : 0);
