/** Founder Command Center helpers. Pure: no database. */

export type PeriodKey = "today" | "yesterday" | "mtd" | "target";

export type CompareCard = {
  key: string;
  label: string;
  today: number;
  yesterday: number;
  mtd: number;
  target: number | null;
  unit: "inr" | "g" | "n" | "pct";
};

export function yesterdayOf(day: string): string {
  const t = Date.parse(`${day}T00:00:00Z`) - 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

export function conversionRate(signed: number, leads: number): number {
  if (leads <= 0) return 0;
  return Math.round((signed / leads) * 1000) / 10;
}

export function perGram(amount: number, grams: number): number {
  if (grams <= 0) return 0;
  return Math.round((amount / grams) * 100) / 100;
}

export function cpl(spend: number, leads: number): number {
  if (leads <= 0) return 0;
  return Math.round((spend / leads) * 100) / 100;
}

export function cac(spend: number, won: number): number {
  if (won <= 0) return 0;
  return Math.round((spend / won) * 100) / 100;
}

export function meltOutlier(estimateFine: number, meltFine: number, limitPct = 8): boolean {
  if (estimateFine <= 0) return false;
  return (Math.abs(estimateFine - meltFine) / estimateFine) * 100 > limitPct;
}

export const OVERVIEW_LINKS: { href: string; label: string }[] = [
  { href: "/app/desk", label: "Today" },
  { href: "/app/reports", label: "Reports" },
  { href: "/app/marketing", label: "Marketing" },
  { href: "/app/leads", label: "Leads" },
  { href: "/app/followups", label: "Follow-ups" },
  { href: "/app/treasury", label: "Treasury" },
  { href: "/app/hedge", label: "Hedge" },
  { href: "/app/vendors", label: "Vendors" },
  { href: "/app/staff", label: "Staff" },
  { href: "/app/staff/leave", label: "Leave" },
  { href: "/app/staff/payroll", label: "Payroll" },
  { href: "/app/staff/documents", label: "Employee vault" },
  { href: "/app/handover", label: "Handover" },
  { href: "/app/holds", label: "Hold list" },
  { href: "/app/police", label: "Police" },
  { href: "/app/rates", label: "Rates" },
  { href: "/app/alerts", label: "Alerts" },
];
