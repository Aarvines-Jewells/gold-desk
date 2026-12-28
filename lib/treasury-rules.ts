/** Cash float, transfer state and insurance-cap rules. Pure. */

export type FloatState = "ok" | "low" | "high" | "negative";

export function floatState(cash: number, min: number, max: number): FloatState {
  if (cash < 0) return "negative";
  if (cash < min) return "low";
  if (max > 0 && cash > max) return "high";
  return "ok";
}

export function topupAmount(cash: number, min: number, max: number): number {
  if (cash >= min) return 0;
  const target = Math.max(min, Math.min(max || min, Math.round((min + (max || min)) / 2)));
  return Math.max(0, target - Math.max(0, cash));
}

export const TRANSFER_FLOW = ["draft", "dispatched", "in_transit", "received"] as const;

export function nextTransferStatus(status: string): string | null {
  const i = TRANSFER_FLOW.indexOf(status as (typeof TRANSFER_FLOW)[number]);
  if (i < 0 || i === TRANSFER_FLOW.length - 1) return null;
  return TRANSFER_FLOW[i + 1];
}

export function insuranceAlert(insuredValue: number, cap: number): boolean {
  return cap > 0 && insuredValue > cap;
}

export function transferValue(kind: "cash" | "gold", amount: number, fineG: number, ratePerGram: number): number {
  return kind === "cash" ? amount : Math.round(fineG * ratePerGram);
}

export function receiveVariance(sent: number, verified: number, tolerance = 0): boolean {
  return Math.abs(sent - verified) > tolerance;
}
