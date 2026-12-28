/** Incentives, pincode routing, referral commission, SOP. Pure. */

export function incentivePayout(grams: number, target: number, perGram: number): { hit: boolean; extra: number; amount: number } {
  const extra = Math.max(0, grams - target);
  return { hit: grams >= target && target > 0, extra, amount: Math.round(extra * perGram) };
}

export function meltAccuracy(estimateFine: number, meltFine: number): number {
  if (estimateFine <= 0) return 100;
  const drop = Math.abs(estimateFine - meltFine) / estimateFine;
  return Math.max(0, Math.round((1 - drop) * 1000) / 10);
}

export function routePincode(pin: string, routes: { pincode: string; storeId: number }[], fallback: number): number {
  const hit = routes.find((r) => r.pincode === pin);
  return hit?.storeId ?? fallback;
}

export function referralCommission(payout: number, bps: number): number {
  return Math.round((payout * bps) / 10_000);
}

export function nextToken(existing: number[]): number {
  return (existing.length ? Math.max(...existing) : 0) + 1;
}

export function rateGuardProblem(hqRate: number, branchRate: number, guardBps: number): string | null {
  if (!guardBps || hqRate <= 0) return null;
  const drift = Math.abs(branchRate - hqRate) / hqRate * 10_000;
  if (drift > guardBps) return `This store's 24K rate is more than ${guardBps} bps away from HQ.`;
  return null;
}

export function royaltyOnMargin(margin: number, royaltyBps: number): number {
  return Math.round((margin * royaltyBps) / 10_000);
}
