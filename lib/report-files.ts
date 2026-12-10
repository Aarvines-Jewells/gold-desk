import "server-only";
import { toCsv, readRange } from "./register";
import { closedTickets, paymentRows, summarise, ticketRows, watchList, type Filters, type Summary } from "./reports";
import { PAY_MODES, todayIST } from "./rules";

export const SOURCES = { "walk-in": "Walk-in", whatsapp: "WhatsApp", google: "Google", referral: "Referral", instagram: "Instagram", other: "Other" } as const;
export const sourceName = (s: string) => (SOURCES as Record<string, string>)[s] ?? s;

/** Reads the report filters from the address. With no dates given, the report covers this month so far. */
export function readFilters(sp: { from?: string | null; to?: string | null; source?: string | null; staff?: string | null }): Filters {
  const today = todayIST();
  const { from, to } = readRange(sp.from ?? today.slice(0, 8) + "01", sp.to ?? today);
  const staff = Number(sp.staff);
  return { from, to, source: sp.source && sp.source in SOURCES ? sp.source : "", staff: Number.isInteger(staff) && staff > 0 ? staff : null };
}

export const filterQuery = (f: Filters) =>
  "from=" + f.from + "&to=" + f.to + (f.source ? "&source=" + f.source : "") + (f.staff ? "&staff=" + f.staff : "");

const ist = (d: Date) => new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }).replace(",", "");
const g = (n: number) => n.toFixed(3);
const r2 = (n: number) => n.toFixed(2);

export const REPORTS = {
  tickets: "Purchases, one row per ticket",
  daily: "Daily summary",
  monthly: "Monthly summary",
  source: "By source",
  payments: "Payments, for checking against the bank statement",
  cash: "Cash paid, by day and customer",
  closed: "Voided and declined tickets",
  watch: "Red flags, melt losses and disputes",
} as const;
export type ReportName = keyof typeof REPORTS;

function summaryCsv(label: string, rows: Summary[], owner: boolean) {
  const head = [label, "Tickets", "Pure gold g", "Payout Rs", "Cash Rs", "UPI Rs", "Bank Rs", "Exchange Rs", "Not yet paid Rs"];
  if (owner) head.push("Margin at quote Rs", "Realised profit Rs", "Tickets settled");
  return toCsv(head, rows.map((s) => {
    const row: (string | number)[] = [s.key, s.tickets, g(s.fine), s.payout, s.cash, s.upi, s.bank, s.exchange, s.unpaid];
    if (owner) row.push(r2(s.margin), r2(s.realised), s.settled);
    return row;
  }));
}

/** Builds one report as a CSV file. Margin columns are left out unless the reader is the owner. */
export async function reportCsv(name: ReportName, f: Filters, owner: boolean): Promise<{ csv: string; rows: number }> {
  if (name === "payments" || name === "cash") {
    const all = await paymentRows(f);
    if (name === "payments") {
      return {
        rows: all.length,
        csv: toCsv(["Paid at (IST)", "Ticket", "Customer", "Mode", "Amount Rs", "Bank reference", "Account holder", "Name matched ID", "Exception allowed", "Recorded by"],
          all.map((p) => [ist(p.paid_at), p.number, p.customer, PAY_MODES[p.mode as keyof typeof PAY_MODES] ?? p.mode, p.amount, p.utr ?? "", p.holder_name ?? "",
            p.name_matched ? "yes" : "NO", p.exception_reason ?? "", p.paid_by])),
      };
    }
    const cash = all.filter((p) => p.mode === "cash");
    return { rows: cash.length, csv: toCsv(["Date", "Customer", "Ticket", "Cash Rs", "Recorded by"], cash.map((p) => [p.day, p.customer, p.number, p.amount, p.paid_by])) };
  }
  if (name === "closed") {
    const rows = await closedTickets(f);
    return { rows: rows.length, csv: toCsv(["Created (IST)", "Ticket", "Status", "Customer", "Staff", "Offer Rs", "Note"],
      rows.map((c) => [ist(c.created_at), c.number, c.status, c.customer_name, c.staff, c.total ?? "", c.why ?? ""])) };
  }
  if (name === "watch") {
    const rows = await watchList(f);
    return { rows: rows.length, csv: toCsv(["Date (IST)", "Ticket", "Customer", "What", "Detail"], rows.map((w) => [ist(w.at), w.number, w.customer_name, w.kind, w.detail])) };
  }
  const rows = await ticketRows(f);
  if (name === "daily") return { rows: rows.length, csv: summaryCsv("Date", summarise(rows, (r) => r.day), owner) };
  if (name === "monthly") return { rows: rows.length, csv: summaryCsv("Month", summarise(rows, (r) => r.day.slice(0, 7)), owner) };
  if (name === "source") return { rows: rows.length, csv: summaryCsv("Source", summarise(rows, (r) => sourceName(r.source)), owner) };
  const head = ["Signed (IST)", "Ticket", "Customer", "Source", "Staff", "Pure gold g", "Payout Rs", "Cash Rs", "UPI Rs", "Bank Rs", "Exchange Rs", "Not yet paid Rs", "Lot", "Lot status"];
  if (owner) head.push("Gold value at market Rs", "Margin at quote Rs", "Realised profit Rs");
  return {
    rows: rows.length,
    csv: toCsv(head, rows.map((r) => {
      const row: (string | number)[] = [ist(r.signed_at), r.number, r.customer, sourceName(r.source), r.staff, g(r.fine), r.total, r.cash, r.upi, r.bank, r.exchange,
        r.total - r.cash - r.upi - r.bank - r.exchange, r.lot_number ?? "", r.lot_status ?? ""];
      if (owner) row.push(r2(r.market), r2(r.market - r.total), r.realised === null ? "" : r2(r.realised));
      return row;
    })),
  };
}
