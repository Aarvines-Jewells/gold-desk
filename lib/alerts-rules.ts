/** Ops alert classification. Pure. */

export type AlertDraft = { kind: string; severity: "info" | "warn" | "alert"; title: string; body: string; href: string };

export function staleRateAlert(storeName: string, hours: number): AlertDraft | null {
  if (hours <= 24) return null;
  return {
    kind: "stale_rate", severity: hours > 48 ? "alert" : "warn",
    title: `Rates stale at ${storeName}`,
    body: `Last published ${Math.round(hours)} hours ago. Publish today's rates before buying.`,
    href: "/app/rates",
  };
}

export function calibrationAlert(label: string, daysLeft: number): AlertDraft | null {
  if (daysLeft > 30) return null;
  const severity = daysLeft <= 7 ? "alert" : daysLeft <= 15 ? "warn" : "info";
  return {
    kind: "calibration", severity,
    title: `${label} verification ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`,
    body: "Legal Metrology certificates must be in date before the scale or XRF is used on a ticket.",
    href: "/app/settings#devices",
  };
}

export function negativeBalanceAlert(storeName: string, book: "cash" | "bank", amount: number): AlertDraft | null {
  if (amount >= 0) return null;
  return {
    kind: "negative_balance", severity: "alert",
    title: `${storeName} ${book} book is negative`,
    body: `The ${book} balance is Rs ${Math.round(amount).toLocaleString("en-IN")}.`,
    href: "/app/books",
  };
}

export function meltVarianceAlert(storeName: string, dropPct: number, limit: number): AlertDraft | null {
  if (dropPct <= limit) return null;
  return {
    kind: "melt_variance", severity: "warn",
    title: `High melt loss at ${storeName}`,
    body: `Average pure-gold drop is ${dropPct.toFixed(1)}% against a ${limit}% approval line.`,
    href: "/app/reports",
  };
}

export function unhedgedAlert(fineG: number, hedgedG: number, rate: number): AlertDraft | null {
  const open = fineG - hedgedG;
  if (open < 50) return null;
  return {
    kind: "unhedged", severity: open >= 200 ? "alert" : "warn",
    title: "Unhedged gold exposure",
    body: `${open.toFixed(3)} g fine gold is unhedged, about Rs ${Math.round(open * rate).toLocaleString("en-IN")} at the live rate.`,
    href: "/app/hedge",
  };
}

export function cashFloatAlert(storeName: string, state: "ok" | "low" | "high" | "negative", cash: number): AlertDraft | null {
  if (state === "ok") return null;
  return {
    kind: "cash_float", severity: state === "negative" || state === "low" ? "alert" : "warn",
    title: `${storeName} cash float is ${state}`,
    body: `Drawer cash is Rs ${Math.round(cash).toLocaleString("en-IN")}.`,
    href: "/app/treasury",
  };
}
