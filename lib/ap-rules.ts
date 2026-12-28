/** Vendor bill GST, TDS, aging and ITC export. Pure: no database. */

import { gstOn } from "./books.ts";
import type { Line } from "./ledger.ts";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const VENDOR_CATEGORIES = [
  "landlord", "security", "refiner", "scale_xrf_amc", "utilities", "marketing_agency", "other",
] as const;
export type VendorCategory = (typeof VENDOR_CATEGORIES)[number];

export const TDS_SECTIONS = ["194C", "194I", "194J", "none"] as const;
export type TdsSection = (typeof TDS_SECTIONS)[number];

export const DEFAULT_TDS_RATE: Record<TdsSection, number> = {
  "194C": 1,
  "194I": 10,
  "194J": 10,
  none: 0,
};

export const CATEGORY_EXPENSE: Record<VendorCategory, string> = {
  landlord: "expense:rent",
  security: "expense:security",
  refiner: "expense:refining",
  scale_xrf_amc: "expense:amc",
  utilities: "expense:utilities",
  marketing_agency: "expense:marketing",
  other: "expense:other",
};

export type BillTax = {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  gst: number;
  tds: number;
  netPayable: number;
};

export function billTax(p: {
  taxable: number;
  gstRate: number;
  buyerGstin: string;
  vendorGstin: string;
  tdsRate: number;
}): BillTax {
  const tax = gstOn(p.taxable, p.gstRate, p.vendorGstin, p.buyerGstin);
  const tds = r2((p.taxable * Math.max(0, p.tdsRate)) / 100);
  const netPayable = r2(tax.taxable + tax.gst - tds);
  return { taxable: tax.taxable, cgst: tax.cgst, sgst: tax.sgst, igst: tax.igst, gst: tax.gst, tds, netPayable };
}

export function billProblem(p: { invoiceNo: string; invoiceOn: string; dueOn: string; taxable: number }): string | null {
  if (!p.invoiceNo.trim()) return "Enter the vendor invoice number.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.invoiceOn) || !/^\d{4}-\d{2}-\d{2}$/.test(p.dueOn)) return "Enter the invoice date and due date.";
  if (p.dueOn < p.invoiceOn) return "The due date cannot be before the invoice date.";
  if (!(p.taxable > 0)) return "Enter a taxable amount above zero.";
  return null;
}

export type AgingBucket = "due" | "0-15" | "16-30" | "30+";

export function agingBucket(dueOn: string, today: string): AgingBucket {
  if (dueOn >= today) return "due";
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueOn}T00:00:00Z`)) / 86_400_000);
  if (days <= 15) return "0-15";
  if (days <= 30) return "16-30";
  return "30+";
}

export function agingTotals(rows: { due_on: string; net_payable: number; status: string }[], today: string): Record<AgingBucket, number> {
  const out: Record<AgingBucket, number> = { due: 0, "0-15": 0, "16-30": 0, "30+": 0 };
  for (const r of rows) {
    if (r.status !== "approved") continue;
    out[agingBucket(r.due_on, today)] = r2(out[agingBucket(r.due_on, today)] + r.net_payable);
  }
  return out;
}

const line = (key: string, code: string, name: string, type: Line["type"], debit: number, credit: number): Line => ({
  key, code, name, type, debit: r2(debit), credit: r2(credit),
});

/** Accrual on approval: expense and input GST, credit vendor payable and TDS withheld. */
export function vendorAccrualLines(p: {
  expenseKey: string; taxable: number; cgst: number; sgst: number; igst: number; tds: number; netPayable: number;
}): Line[] {
  const lines: Line[] = [
    line(p.expenseKey, "5300", p.expenseKey.replace("expense:", "Expense: ").replace(/_/g, " "), "expense", p.taxable, 0),
  ];
  const gst = r2(p.cgst + p.sgst + p.igst);
  if (gst > 0) lines.push(line("input_gst", "1400", "Input GST (ITC)", "asset", gst, 0));
  if (p.netPayable > 0) lines.push(line("vendor_payable", "2400", "Vendor bills payable", "liability", 0, p.netPayable));
  if (p.tds > 0) lines.push(line("tds_payable", "2210", "TDS payable", "liability", 0, p.tds));
  return lines;
}

export function vendorPayLines(net: number, mode: "cash" | "bank", cashOrBankKey: string): Line[] {
  if (!(net > 0)) return [];
  return [
    line("vendor_payable", "2400", "Vendor bills payable", "liability", net, 0),
    line(cashOrBankKey, mode === "cash" ? "1000" : "1100", mode === "cash" ? "Cash in hand" : "Bank", "asset", 0, net),
  ];
}

export function itcCsv(rows: {
  invoice_no: string; invoice_on: string; vendor: string; gstin: string;
  taxable: number; cgst: number; sgst: number; igst: number; tds: number; net_payable: number;
}[]): string {
  const head = "Invoice,Date,Vendor,GSTIN,Taxable,CGST,SGST,IGST,TDS,Net payable";
  const body = rows.map((r) => [
    csv(r.invoice_no), r.invoice_on, csv(r.vendor), csv(r.gstin),
    r.taxable.toFixed(2), r.cgst.toFixed(2), r.sgst.toFixed(2), r.igst.toFixed(2), r.tds.toFixed(2), r.net_payable.toFixed(2),
  ].join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}

const csv = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
