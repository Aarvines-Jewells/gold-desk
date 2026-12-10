"use server";

import { requireUser } from "@/lib/auth";
import { readFilters } from "@/lib/report-files";
import { paymentRows } from "@/lib/reports";
import { matchStatement, type StatementMatch } from "@/lib/rules";
import { audit } from "@/lib/server";

export type ReconcileRow = { id: number; ticket_id: number; number: string; day: string; customer: string; mode: string; amount: number; utr: string; status: StatementMatch };
export type ReconcileState = { error?: string; from?: string; to?: string; file?: string; rows?: ReconcileRow[] } | null;

const MAX_BYTES = 800_000;

/** Checks every UPI and bank payout in a date range against a bank statement export. The statement itself is not stored. */
export async function checkStatement(_prev: ReconcileState, form: FormData): Promise<ReconcileState> {
  const user = await requireUser(["owner", "manager", "accountant"]);
  const f = readFilters({ from: String(form.get("from") ?? ""), to: String(form.get("to") ?? "") });
  const file = form.get("statement");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the bank statement file.", from: f.from, to: f.to };
  if (file.size > MAX_BYTES) return { error: "That file is too large. Export a shorter period, as CSV or text, under 800 KB.", from: f.from, to: f.to };
  const text = await file.text();
  if (text.includes("\u0000") || text.startsWith("%PDF") || text.startsWith("PK"))
    return { error: "That file is not plain text. Download the statement from your bank as CSV or text, not PDF or Excel.", from: f.from, to: f.to };
  const payments = (await paymentRows(f)).filter((p) => ["upi", "imps", "neft", "rtgs"].includes(p.mode));
  const status = matchStatement(text, payments.map((p) => ({ utr: p.utr ?? "", amount: p.amount })));
  const rows = payments.map((p, i) => ({
    id: p.id, ticket_id: p.ticket_id, number: p.number, day: p.day, customer: p.customer, mode: p.mode, amount: p.amount, utr: p.utr ?? "", status: status[i],
  }));
  const count = (s: StatementMatch) => rows.filter((r) => r.status === s).length;
  await audit(user.id, "Bank statement checked",
    `${f.from} to ${f.to}: ${rows.length} payouts, ${count("matched")} matched, ${count("amount_differs")} amount differs, ${count("missing")} not found`);
  return { from: f.from, to: f.to, file: file.name.slice(0, 80), rows };
}
