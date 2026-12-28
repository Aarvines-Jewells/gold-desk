/** Stolen-gold controls that do not need the database: identity, velocity, and the holding period. */

export type ComplianceSettings = {
  /** Days a flagged ticket waits before melting and before a refiner lot. A shop setting, not a statute. 0 switches it off. */
  holdDays: number;
  /** When on, every ticket waits. When off, only flagged tickets wait. */
  holdAll: boolean;
  /** Flag when signed sales in 30 days reach this number, including the one being signed. */
  sales30: number;
  /** Flag when signed sales in 90 days reach this number. */
  sales90: number;
  /** Flag when cash was paid on this many different days in the last 7. */
  cashDays7: number;
  /** Cash at or above this percent of the daily cap counts as "just under the cap". */
  nearCapPct: number;
  /** That near-cap cash on this many days is structuring. */
  nearCapTimes: number;
  /** This many small pieces on one visit is a flag. */
  smallPieces: number;
  /** A piece at or under this many grams is "small". */
  smallGrams: number;
  booksYears: number;
  pmlaYears: number;
  /** Monthly cash at which the owner is warned. */
  pmlaWarn: number;
  /** Monthly cash at which the owner is alerted. */
  pmlaAlert: number;
};

export const DEFAULT_COMPLIANCE: ComplianceSettings = {
  holdDays: 7,
  holdAll: false,
  sales30: 2,
  sales90: 3,
  cashDays7: 2,
  nearCapPct: 90,
  nearCapTimes: 2,
  smallPieces: 8,
  smallGrams: 3,
  booksYears: 8,
  pmlaYears: 5,
  pmlaWarn: 500_000,
  pmlaAlert: 1_000_000,
};

export const GOLD_SOURCES = {
  inherited: "Inherited",
  bill: "Bought, and they have a bill",
  gift: "Gift",
  scrap: "Old jewellery of their own",
  other: "Other",
} as const;
export type GoldSource = keyof typeof GOLD_SOURCES;

export function complianceProblem(c: ComplianceSettings): string | null {
  if (!Number.isInteger(c.holdDays) || c.holdDays < 0 || c.holdDays > 15) return "The holding period is a whole number of days from 0 to 15.";
  for (const n of [c.sales30, c.sales90, c.cashDays7, c.nearCapTimes, c.smallPieces]) {
    if (!Number.isInteger(n) || n < 1 || n > 100) return "Those counts must be whole numbers from 1 to 100.";
  }
  if (c.nearCapPct < 50 || c.nearCapPct > 100) return "The near-cap percent is between 50 and 100.";
  if (!(c.smallGrams > 0 && c.smallGrams <= 50)) return "The small-piece weight is between 0 and 50 grams.";
  if (c.booksYears < 5 || c.booksYears > 15 || c.pmlaYears < 5 || c.pmlaYears > 15) return "Retention is between 5 and 15 years. 8 years is the company-books default; 5 years is the PMLA-style default. Confirm both with your CA.";
  return null;
}

const dayMs = 86_400_000;
export const parseDay = (iso: string) => Date.parse(iso.slice(0, 10) + "T00:00:00Z");
export const daysBetween = (earlier: string, later: string) => Math.round((parseDay(later) - parseDay(earlier)) / dayMs);

export function addDays(iso: string, days: number): string {
  const t = parseDay(iso) + days * dayMs;
  return new Date(t).toISOString().slice(0, 10);
}

/** True when a stored end date is still in the future. An owner override lifts it. */
export function holdActive(today: string, until: string | null, overridden: boolean): boolean {
  if (overridden || !until) return false;
  return until.slice(0, 10) > today.slice(0, 10);
}

/** Shown at the counter. It names neither the flag nor the reason. */
export const MELT_WAIT_MESSAGE = "Melt not available today, manager review.";

const FUZZY_REASONS = new Set<MatchReason>(["id", "pan", "account", "upi", "aadhaar-name", "address", "photo"]);

/** A match that is not just the same phone number. Repeat visits on one phone are covered by the velocity rules. */
export function hasFuzzyMatch(reasons: readonly string[]): boolean {
  return reasons.some((r) => FUZZY_REASONS.has(r as MatchReason));
}

/** Name and date of birth together are a hint only. Another signal is required before the visit is treated as the same person. */
export function isSoftHint(reasons: readonly string[]): boolean {
  return reasons.length > 0 && reasons.every((r) => r === "name-dob");
}

export function strongMatch(reasons: readonly string[]): boolean {
  return reasons.some((r) => r !== "name-dob");
}

/** Whether this ticket is one the holding period applies to, before the holdAll switch. */
export function needsCustodyHold(p: { staffFlags: readonly string[]; velocity: boolean; fuzzy: boolean; policeHold: boolean }): boolean {
  return p.staffFlags.length > 0 || p.velocity || p.fuzzy || p.policeHold;
}

/**
 * Unflagged tickets melt and join a lot the same day, even if an older row still has a wait date stored.
 * Flagged tickets, and every ticket when holdAll is on, wait until the stored date. A missing date means
 * the clock has not been written yet, so the wait still applies. A flag that arrives after the gold was
 * melted does not start a new wait.
 */
export function custodyWait(p: {
  today: string;
  until: string | null;
  holdAll: boolean;
  flagged: boolean;
  overridden: boolean;
  alreadyMelted: boolean;
}): { blockMelt: boolean; blockLot: boolean; logAfterMelt: boolean } {
  if (p.overridden) return { blockMelt: false, blockLot: false, logAfterMelt: false };
  if (!p.holdAll && !p.flagged) return { blockMelt: false, blockLot: false, logAfterMelt: false };
  if (p.alreadyMelted && !p.until) return { blockMelt: false, blockLot: false, logAfterMelt: true };
  const clock = p.until == null || holdActive(p.today, p.until, false);
  return { blockMelt: clock && !p.alreadyMelted, blockLot: clock, logAfterMelt: false };
}

export type PersonKeys = {
  phone?: string;
  idNumber?: string;
  pan?: string;
  account?: string;
  upi?: string;
  aadhaarLast4?: string;
  name?: string;
  dob?: string;
  address?: string;
  photoHash?: string;
};

const titles = new Set(["mr", "mrs", "ms", "shri", "smt", "kumari", "dr"]);
export const nameTokens = (s: string | undefined) =>
  (s ?? "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 1 && !titles.has(w));

export const phoneDigits = (s: string | undefined) => {
  const d = (s ?? "").replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
};

const compact = (s: string | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Shared tokens over the shorter name. 1 means every word of the shorter name is in the other. */
export function nameScore(a: string | undefined, b: string | undefined): number {
  const x = nameTokens(a), y = nameTokens(b);
  if (x.length === 0 || y.length === 0) return 0;
  const ys = new Set(y);
  const hit = x.filter((w) => ys.has(w)).length;
  return hit / Math.min(x.length, y.length);
}

export function addressScore(a: string | undefined, b: string | undefined): number {
  const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !["the", "and", "near"].includes(w));
  const x = tokens(a ?? ""), y = tokens(b ?? "");
  if (x.length < 2 || y.length < 2) return 0;
  const ys = new Set(y);
  return x.filter((w) => ys.has(w)).length / Math.min(x.length, y.length);
}

export type MatchReason = "phone" | "id" | "pan" | "account" | "upi" | "aadhaar-name" | "name-dob" | "address" | "photo";

/** Whether two records are the same person. Any one strong key is enough. */
export function identityMatch(a: PersonKeys, b: PersonKeys): MatchReason[] {
  const why: MatchReason[] = [];
  const phone = phoneDigits(a.phone);
  if (phone && phone === phoneDigits(b.phone)) why.push("phone");
  const id = compact(a.idNumber);
  if (id.length >= 5 && id === compact(b.idNumber)) why.push("id");
  const pan = compact(a.pan);
  if (pan.length === 10 && pan === compact(b.pan)) why.push("pan");
  const account = compact(a.account);
  if (account.length >= 9 && account === compact(b.account)) why.push("account");
  const upi = (a.upi ?? "").trim().toLowerCase();
  if (upi.includes("@") && upi === (b.upi ?? "").trim().toLowerCase()) why.push("upi");
  const last4 = (a.aadhaarLast4 ?? "").replace(/\D/g, "");
  if (last4.length === 4 && last4 === (b.aadhaarLast4 ?? "").replace(/\D/g, "") && nameScore(a.name, b.name) >= 1) why.push("aadhaar-name");
  if (a.dob && a.dob === b.dob && nameScore(a.name, b.name) >= 1) why.push("name-dob");
  if (addressScore(a.address, b.address) >= 0.75) why.push("address");
  if (a.photoHash && a.photoHash === b.photoHash) why.push("photo");
  return why;
}

export type Visit = {
  /** yyyy-mm-dd in India. */
  on: string;
  cash: number;
  pieces: number;
  /** Pieces at or under the small-piece weight. */
  smallPieces: number;
  signed: boolean;
};

export type VelocityFlag = { code: string; text: string; blocksCash: boolean };

/**
 * Looks at this visit plus earlier ones for the same person, across stores.
 * `history` must not include the visit being decided.
 */
export function assessVelocity(current: Visit, history: Visit[], cfg: ComplianceSettings, cashCap: number): {
  flags: VelocityFlag[];
  blockCash: boolean;
  needsReview: boolean;
  cash7: number;
  cash30: number;
} {
  const prior = history.filter((h) => h.signed && daysBetween(h.on, current.on) >= 0 && daysBetween(h.on, current.on) <= 90);
  const within = (days: number) => prior.filter((h) => daysBetween(h.on, current.on) <= days);
  const sales30 = within(30).length + (current.signed ? 1 : 0);
  const sales90 = prior.length + (current.signed ? 1 : 0);
  const cashVisits = [...within(30), current].filter((h) => h.cash > 0);
  const days7 = new Set(cashVisits.filter((h) => daysBetween(h.on, current.on) <= 7).map((h) => h.on));
  const near = cashCap > 0 ? cashVisits.filter((h) => h.cash >= (cashCap * cfg.nearCapPct) / 100) : [];
  const cash7 = [...within(7), current].reduce((s, h) => s + (daysBetween(h.on, current.on) <= 7 ? h.cash : 0), 0);
  const cash30 = [...within(30), current].reduce((s, h) => s + h.cash, 0);
  const flags: VelocityFlag[] = [];
  if (sales30 >= cfg.sales30) flags.push({ code: "sales30", text: `${sales30} sales in 30 days.`, blocksCash: true });
  if (sales90 >= cfg.sales90) flags.push({ code: "sales90", text: `${sales90} sales in 90 days.`, blocksCash: true });
  if (days7.size >= cfg.cashDays7) flags.push({ code: "cashDays", text: `Cash was paid on ${days7.size} days in the last 7.`, blocksCash: true });
  if (near.length >= cfg.nearCapTimes) flags.push({ code: "nearCap", text: `Cash was at or above ${cfg.nearCapPct}% of the daily cap on ${near.length} days.`, blocksCash: true });
  if (current.smallPieces >= cfg.smallPieces) flags.push({ code: "smallPieces", text: `${current.smallPieces} small pieces (up to ${cfg.smallGrams} g) in this visit.`, blocksCash: true });
  return { flags, blockCash: flags.some((f) => f.blocksCash), needsReview: flags.length > 0, cash7, cash30 };
}
