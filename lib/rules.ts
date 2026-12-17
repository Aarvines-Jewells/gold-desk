// Compliance rules that do not need the database, so they can be unit tested.

export const ID_TYPES = {
  pan: "PAN card",
  form60: "No PAN: Form 97 declaration with another ID",
  passport: "Passport",
  driving_licence: "Driving licence",
  voter_id: "Voter ID",
} as const;
export type IdType = keyof typeof ID_TYPES;

export const FLAGS = {
  no_id: "No ID, or reluctant to show one",
  hurry: "In an unusual hurry",
  price_insensitive: "Does not care about the price",
  fresh_cut_marks: "Fresh cut marks on the item",
  stones_removed: "Stones freshly removed",
  not_id_holder: "Seller is not the person on the ID",
  pressure: "Someone else is pressing the seller",
  repeat_seller: "Sells unusually often",
  cash_only: "Wants cash only, or asks how to stay under the limit",
  young: "Looks young, or someone else is directing them",
  snapped: "Clasp snapped, or the piece looks snatched",
  tagged: "New, tagged, or a recent hallmark, and no bill",
  far_away: "Address is far away, with no reason to be here",
} as const;

export const OWNERSHIP_DECLARATION =
  "I declare that I am the lawful owner of this gold, that I came by it lawfully, and that it is not stolen, snatched or pledged. I know that a false statement here is an offence. I understand that these records, including my identity and photographs, may be shown to the police if they ask for them in writing.";
export type Flag = keyof typeof FLAGS;

export const PAY_MODES = { cash: "Cash", upi: "UPI", imps: "IMPS", neft: "NEFT", rtgs: "RTGS", exchange: "Exchange invoice" } as const;
/** The ways money is paid out by hand. "exchange" is only ever recorded by an exchange invoice. */
export const MANUAL_MODES = ["cash", "upi", "imps", "neft", "rtgs"] as const;
export type PayMode = keyof typeof PAY_MODES;

const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const UPI = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/;

export const isPan = (s: string) => PAN.test(s);
export const isIfsc = (s: string) => IFSC.test(s);
export const isUpi = (s: string) => UPI.test(s);
export const isAccountNo = (s: string) => /^[0-9]{9,18}$/.test(s);

/** True for anything that is a full 12-digit Aadhaar number once spaces and dashes are removed. */
export const looksLikeAadhaar = (s: string) => /^[0-9]{12}$/.test(s.replace(/[^0-9A-Za-z]/g, ""));

/** An Indian mobile number as 10 digits, or null. Accepts spaces, dashes and a +91 / 0 prefix. */
export function mobile(raw: string): string | null {
  let d = raw.replace(/[\s()-]/g, "");
  if (d.startsWith("+91")) d = d.slice(3);
  else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9][0-9]{9}$/.test(d) ? d : null;
}

/** The last 10 digits, used to recognise the same phone however it was typed. */
export const phoneKey = (raw: string) => raw.replace(/\D/g, "").slice(-10);

/** Age in whole years on a given day. Dates are yyyy-mm-dd. */
export function ageOn(dob: string, today: string): number {
  const [y, m, d] = dob.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
}

/** Today's date in India as yyyy-mm-dd. */
export const todayIST = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

const nameWords = (s: string) =>
  s.toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/)
    .filter((w) => w && !["MR", "MRS", "MS", "SHRI", "SMT", "KUMARI", "DR"].includes(w)).sort();

/** The account holder is the customer when the same words make up both names, in any order. */
export function sameName(a: string, b: string): boolean {
  const x = nameWords(a), y = nameWords(b);
  return x.length > 0 && x.length === y.length && x.every((w, i) => w === y[i]);
}

/** Shows only the last four characters. */
export const mask = (s: string | null | undefined) => (s ? (s.length <= 4 ? s : "X".repeat(s.length - 4) + s.slice(-4)) : "");

export type KycInput = {
  legal_name: string; dob: string; address: string; id_type: string; id_number: string;
  aadhaar_last4: string; aadhaar_consent: boolean; data_consent: boolean;
};

/** The first problem with what was typed into the KYC form, or null. */
export function kycProblem(k: KycInput, today: string): string | null {
  if (k.legal_name.length < 3 || k.legal_name.length > 80) return "Enter the full name exactly as it is on the ID.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(k.dob) || Number.isNaN(Date.parse(k.dob)) || k.dob > today) return "Enter the date of birth.";
  const age = ageOn(k.dob, today);
  if (age < 18) return "The seller must be 18 or older.";
  if (age > 120) return "Check the date of birth.";
  if (k.address.length < 10 || k.address.length > 300) return "Enter the full home address (at least 10 characters).";
  if (!(k.id_type in ID_TYPES)) return "Choose the type of ID.";
  if (looksLikeAadhaar(k.id_number)) return "Do not enter a full Aadhaar number. Use PAN or another ID here, and record only the last 4 Aadhaar digits below.";
  if (k.id_type === "pan" ? !isPan(k.id_number) : !/^[A-Z0-9/-]{5,20}$/.test(k.id_number))
    return k.id_type === "pan" ? "A PAN is 5 letters, 4 digits and a letter, for example ABCDE1234F." : "Enter the ID number: 5 to 20 letters and digits.";
  if (k.aadhaar_last4 && !/^[0-9]{4}$/.test(k.aadhaar_last4)) return "Enter only the last 4 digits of the Aadhaar number.";
  if (k.aadhaar_last4 && !k.aadhaar_consent) return "Tick the customer's consent to record the last 4 Aadhaar digits, or leave them blank.";
  if (!k.data_consent) return "The customer must agree to their details being recorded.";
  return null;
}

export type KycState = {
  id_type: string; id_file: number | null; photo_file: number | null; verified_by: number | null;
} | null;

/** What is still missing before the customer's identity counts as checked. Empty means complete. */
export function kycMissing(k: KycState): string[] {
  if (!k) return ["Customer details and ID"];
  const out: string[] = [];
  if (!k.id_file) out.push("Photo of the ID");
  if (!k.photo_file) out.push("Photo of the customer");
  if (!k.verified_by) out.push("Staff confirmation that the original ID was seen");
  return out;
}

/** How far the pure gold fell from the estimate to the melt result, in percent. 0 when it did not fall. */
export const fineDropPercent = (estimateFine: number, meltFine: number) =>
  estimateFine > 0 && meltFine < estimateFine ? ((estimateFine - meltFine) / estimateFine) * 100 : 0;

export type SignCheck = {
  kyc: KycState; total: number; panGate: number;
  flags: string[]; flagsReviewed: boolean;
  /** A photo of the signed Form 97 is on the ticket. Required above the PAN threshold when there is no PAN. */
  form97OnFile?: boolean;
  /** Only for the final signature after melting. */
  melt?: { dropPercent: number; threshold: number; approved: boolean };
  /** Where the gold came from. Required once the desk asks for it. */
  goldSource?: string | null;
  sourceRequired?: boolean;
  /** Automatic repeat-seller or structuring flag still needs a manager. */
  velocityReview?: boolean;
};

/** Everything that stops the customer from signing. Empty means they may sign. */
export function signBlockers(c: SignCheck): string[] {
  const missing = kycMissing(c.kyc);
  const out = missing.length > 0 ? [`KYC is not complete. Still needed: ${missing.join(", ").toLowerCase()}.`] : [];
  if (c.kyc && c.total > c.panGate && !["pan", "form60"].includes(c.kyc.id_type))
    out.push(`This payout is above Rs ${c.panGate.toLocaleString("en-IN")}, so the ID must be a PAN or a Form 97 declaration.`);
  if (c.kyc && c.total > c.panGate && c.kyc.id_type === "form60" && !c.form97OnFile)
    out.push(`This payout is above Rs ${c.panGate.toLocaleString("en-IN")} and the customer has no PAN. Upload a photo of the signed Form 97 before they sign.`);
  if (c.sourceRequired && !c.goldSource) out.push("Record where the gold came from before the customer signs.");
  if (c.flags.length > 0 && !c.flagsReviewed) out.push("Red flags were recorded. The owner or a manager must review them first.");
  if (c.velocityReview) out.push("This seller matches a repeat or structuring rule. The owner or a manager must review it, and write why, before anyone signs.");
  if (c.melt && c.melt.dropPercent > c.melt.threshold && !c.melt.approved)
    out.push(`Pure gold fell ${c.melt.dropPercent.toFixed(2)}% in the melt, above the ${c.melt.threshold}% limit. The owner or a manager must approve it first.`);
  return out;
}

export type PayInput = {
  mode: string; amount: number; holder_name: string; account_no: string; account_no2: string;
  ifsc: string; upi_id: string; utr: string;
};

/** The first problem with a payment as typed, or null. Limits that need the database are checked separately. */
export function paymentProblem(p: PayInput, remaining: number): string | null {
  if (!(MANUAL_MODES as readonly string[]).includes(p.mode)) return "Choose how the money is paid.";
  if (!Number.isInteger(p.amount) || p.amount <= 0) return "Enter the amount in whole rupees.";
  if (p.amount > remaining) return `Only Rs ${remaining.toLocaleString("en-IN")} is left to pay on this ticket.`;
  if (p.mode === "cash") return null;
  if (p.holder_name.length < 3) return "Enter the account holder's name as the bank or UPI app shows it.";
  if (p.mode === "upi") {
    if (!isUpi(p.upi_id)) return "Enter a valid UPI ID, for example name@bank.";
  } else {
    if (!isAccountNo(p.account_no)) return "The account number must be 9 to 18 digits.";
    if (p.account_no !== p.account_no2) return "The two account numbers do not match. Enter them again.";
    if (!isIfsc(p.ifsc)) return "The IFSC is 4 letters, a zero, then 6 letters or digits, for example HDFC0001234.";
  }
  if (!/^[A-Za-z0-9]{6,30}$/.test(p.utr)) return "Enter the bank reference (UTR) of the transfer: 6 to 30 letters and digits.";
  return null;
}

// ---------- weighing and testing ----------

export const CUSTODY = {
  sealed: "Sealed in a tamper-evident bag",
  to_melter: "Handed to the melter",
  melted: "Melted and received back",
  stored: "Put in the safe",
  returned: "Returned to the customer",
  note: "Owner note",
} as const;
export type CustodyType = keyof typeof CUSTODY;

/** A scale may be used while it is switched on and its verification certificate is in date. */
export const scaleUsable = (d: { active: boolean; valid_until: string | null }, today: string) =>
  d.active && d.valid_until !== null && d.valid_until >= today;

/** An XRF machine may be used while it is switched on and its last calibration check passed. */
export const xrfUsable = (d: { active: boolean; check_passed: boolean | null }) => d.active && d.check_passed === true;

/** The problem with two weighings of the same item, or null when they agree. */
export function weighProblem(first: number, second: number, spread: number): string | null {
  if (!(second > 0)) return "Weigh the item a second time and enter that weight too.";
  const gap = Math.abs(first - second);
  // A hair of tolerance so 0.02 against a 0.02 limit is not refused by floating-point error.
  return gap > spread + 1e-9
    ? `The two weighings differ by ${gap.toFixed(3)} g, more than the ${spread} g allowed. Weigh the item again.`
    : null;
}

/** The purity to pay on (the average of the readings) and how far apart the readings are. */
export function readingStats(readings: number[]): { mean: number; spread: number } {
  const mean = Math.round((readings.reduce((s, r) => s + r, 0) / readings.length) * 100) / 100;
  return { mean, spread: Math.round((Math.max(...readings) - Math.min(...readings)) * 100) / 100 };
}

// ---------- extra tests on high-value items ----------

export type ExtraTests = {
  /** Weight of the item hanging in water, in grams. With the dry weight this gives its density. */
  waterWeight?: number;
  density?: number;
  cut?: "pass" | "fail";
  note?: string;
};

/** Density from a dry weight and the weight read while the item hangs in water. */
export const densityOf = (dry: number, inWater: number) => Math.round((dry / (dry - inWater)) * 100) / 100;

/**
 * The lowest density solid gold of this purity can have, taking copper (the lightest common alloy metal) as the rest.
 * Stones, hollow parts and solder lower the reading, so a low figure is a reason to look closer, not proof.
 */
export const minDensity = (purity: number) => Math.round((1 / (purity / 100 / 19.32 + (1 - purity / 100) / 8.96)) * 100) / 100;

export const densityLow = (purity: number, density: number) => density < minDensity(purity) * 0.97;

/** What still has to be tested before a set of items can be quoted. `threshold` 0 switches the rule off. */
export function extraTestProblem(
  items: { description: string; payout: number; readings: number[] | null; purity_source: string; extra_tests: ExtraTests | null }[],
  threshold: number,
): string | null {
  if (!(threshold > 0)) return null;
  for (const it of items) {
    const t = it.extra_tests;
    if (t?.cut === "fail") return `${it.description} failed the cut test. Remove it from the ticket: it cannot be bought.`;
    if (it.payout < threshold) continue;
    const limit = `Rs ${threshold.toLocaleString("en-IN")}`;
    if (it.purity_source === "xrf" && (it.readings?.length ?? 0) < 2)
      return `${it.description} is quoted above ${limit}, so it needs XRF readings at two or more points. Remove it and add it again with the readings.`;
    if (!t || (t.density === undefined && t.cut === undefined))
      return `${it.description} is quoted above ${limit}, so it needs a density test or a cut test. Remove it and add it again with the test.`;
  }
  return null;
}

// ---------- bank statement check ----------

export type StatementMatch = "matched" | "amount_differs" | "missing";

/**
 * Looks for each bank reference in the text of a bank statement export.
 * A payment is matched when one line holds both its reference and its amount.
 */
export function matchStatement(statement: string, payments: { utr: string; amount: number }[]): StatementMatch[] {
  const lines = statement.split(/\r?\n/).map((l) => l.toUpperCase());
  return payments.map((p) => {
    const ref = p.utr.trim().toUpperCase();
    if (ref.length < 6) return "missing";
    const hits = lines.filter((l) => l.includes(ref));
    if (hits.length === 0) return "missing";
    const has = (l: string) =>
      (l.replace(/(\d),(?=\d)/g, "$1").match(/\d+(?:\.\d+)?/g) ?? []).some((n) => Math.abs(Number(n) - p.amount) < 0.005);
    return hits.some(has) ? "matched" : "amount_differs";
  });
}
