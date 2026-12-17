import type { RegisterRow } from "./data";
import { ID_TYPES, mask, todayIST } from "./rules";

/** Reads a from/to date range from the query string. Defaults to today in India. */
export function readRange(from?: string, to?: string) {
  const ok = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null);
  const today = todayIST();
  const a = ok(from) ?? today, b = ok(to) ?? a;
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

export const idRef = (r: RegisterRow, full: boolean) =>
  r.id_type && r.id_number
    ? `${ID_TYPES[r.id_type]} ${full ? r.id_number : mask(r.id_number)}${r.aadhaar_last4 ? `, Aadhaar ending ${r.aadhaar_last4}` : ""}`
    : "No KYC on record";

export const payState = (r: RegisterRow) => (r.paid >= (r.total ?? 0) ? "PAID" : r.paid > 0 ? "PART PAID" : "SIGNED, NOT PAID");

const istStamp = (d: Date) =>
  new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }).replace(",", "");

// A leading = + - or @ would be run as a formula by spreadsheet programs.
const cell = (v: string | number) => {
  const s = String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** A CSV file with a byte-order mark, so spreadsheet programs read names and rupee figures correctly. */
export const toCsv = (head: string[], rows: (string | number)[][]) =>
  "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export function registerCsv(rows: RegisterRow[]): string {
  const head = ["Date and time (IST)", "Ticket", "Seller name", "Address", "Mobile", "ID", "Items", "Gross g", "Net g", "Pure gold g",
    "Price paid Rs", "Payments", "Status", "Why it stopped", "Staff"];
  const lines = rows.map((r) => [
    istStamp(r.signed_at), r.number, r.legal_name ?? r.customer_name, r.address ?? "", r.phone, idRef(r, true), r.items ?? "",
    (r.gross ?? 0).toFixed(3), (r.net ?? 0).toFixed(3), (r.fine ?? 0).toFixed(3), r.total ?? 0, r.payments, r.status === "signed" ? payState(r) : r.status, r.left_reason ?? "", r.staff,
  ].map(cell).join(","));
  return "﻿" + [head.map(cell).join(","), ...lines].join("\r\n") + "\r\n";
}
