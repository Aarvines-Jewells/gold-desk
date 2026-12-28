/** Follow-up queue rules. Pure: no database. */

export const FOLLOWUP_KINDS = ["missed_call", "unbooked_quote", "visit_noshow", "review_request"] as const;
export type FollowupKind = (typeof FOLLOWUP_KINDS)[number];

export const FOLLOWUP_LABEL: Record<FollowupKind, string> = {
  missed_call: "Missed call",
  unbooked_quote: "Unbooked rate quote",
  visit_noshow: "Visit no-show",
  review_request: "Google review request",
};

export function followupDue(createdAt: Date | string, delayHours: number, now = new Date()): boolean {
  const start = new Date(createdAt).getTime();
  return now.getTime() >= start + delayHours * 3_600_000;
}

export function reviewBody(template: string, reviewUrl: string): string {
  const url = reviewUrl.trim();
  if (!url) return template;
  return template.includes(url) ? template : `${template} ${url}`.trim();
}

export function quoteLooksUnbooked(p: { status: string; notes: string; booked: boolean }): boolean {
  if (p.booked || p.status === "booked" || p.status === "won" || p.status === "lost") return false;
  const text = p.notes.toLowerCase();
  return text.includes("rate") || text.includes("quote") || text.includes("price") || p.status === "new" || p.status === "contacted";
}
