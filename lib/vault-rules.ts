/** Employee document expiry. Pure: no database. */

export const STAFF_DOC_KINDS = ["kyc", "police_verification", "offer_letter", "sop_signoff", "other"] as const;
export type StaffDocKind = (typeof STAFF_DOC_KINDS)[number];

export const STAFF_DOC_LABEL: Record<StaffDocKind, string> = {
  kyc: "KYC",
  police_verification: "Police verification",
  offer_letter: "Offer letter",
  sop_signoff: "SOP / training sign-off",
  other: "Other",
};

export const FILE_KIND_FOR_DOC: Record<StaffDocKind, string> = {
  kyc: "staff_kyc",
  police_verification: "staff_police",
  offer_letter: "staff_offer",
  sop_signoff: "staff_sop",
  other: "staff_other",
};

export function daysUntil(expiresOn: string, today: string): number {
  return Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export function expiryAlert(expiresOn: string | null, today: string, windowDays = 30): "expired" | "soon" | null {
  if (!expiresOn) return null;
  const days = daysUntil(expiresOn, today);
  if (days < 0) return "expired";
  if (days <= windowDays) return "soon";
  return null;
}

export function policeCertsDue<T extends { kind: string; expires_on: string | null }>(rows: T[], today: string, windowDays = 30): T[] {
  return rows.filter((r) => r.kind === "police_verification" && expiryAlert(r.expires_on, today, windowDays) !== null);
}
