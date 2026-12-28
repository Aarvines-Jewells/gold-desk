/** Leave day counts. Pure: no database. */

export const LEAVE_KINDS = ["CL", "SL", "EL", "LWP"] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];

export const LEAVE_LABEL: Record<LeaveKind, string> = {
  CL: "Casual leave",
  SL: "Sick leave",
  EL: "Earned leave",
  LWP: "Leave without pay",
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

export function eachDay(fromOn: string, toOn: string): string[] {
  const out: string[] = [];
  const start = Date.parse(`${fromOn}T00:00:00Z`);
  const end = Date.parse(`${toOn}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return out;
  for (let t = start; t <= end; t += 86_400_000) out.push(iso(new Date(t)));
  return out;
}

export function daysInclusive(fromOn: string, toOn: string): number {
  return eachDay(fromOn, toOn).length;
}

export function monthBounds(month: string): { start: string; end: string; days: number } {
  const start = month.slice(0, 8) + "01";
  const y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${start.slice(0, 8)}${String(days).padStart(2, "0")}`;
  return { start, end, days };
}

export function overlapDays(fromOn: string, toOn: string, rangeStart: string, rangeEnd: string): number {
  const from = fromOn > rangeStart ? fromOn : rangeStart;
  const to = toOn < rangeEnd ? toOn : rangeEnd;
  return daysInclusive(from, to);
}

export type LeaveSlice = { kind: LeaveKind; from_on: string; to_on: string; status: string };

export function leaveDaysInMonth(rows: LeaveSlice[], month: string): { paid: number; lwp: number; byKind: Record<LeaveKind, number> } {
  const { start, end } = monthBounds(month);
  const byKind: Record<LeaveKind, number> = { CL: 0, SL: 0, EL: 0, LWP: 0 };
  for (const row of rows) {
    if (row.status !== "approved") continue;
    const n = overlapDays(row.from_on, row.to_on, start, end);
    byKind[row.kind] += n;
  }
  return { paid: byKind.CL + byKind.SL + byKind.EL, lwp: byKind.LWP, byKind };
}

export function leaveProblem(p: { kind: string; fromOn: string; toOn: string; reason: string }): string | null {
  if (!LEAVE_KINDS.includes(p.kind as LeaveKind)) return "Choose CL, SL, EL or LWP.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.fromOn) || !/^\d{4}-\d{2}-\d{2}$/.test(p.toOn)) return "Enter a valid date range.";
  if (p.toOn < p.fromOn) return "The last day cannot be before the first day.";
  if (p.reason.trim().length < 3) return "Write a short reason.";
  if (daysInclusive(p.fromOn, p.toOn) > 31) return "A single request cannot be longer than 31 days.";
  return null;
}
