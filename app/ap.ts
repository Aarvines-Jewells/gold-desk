"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { BOOKS, requireUser } from "@/lib/auth";
import {
  CATEGORY_EXPENSE, DEFAULT_TDS_RATE, TDS_SECTIONS, VENDOR_CATEGORIES, billProblem, billTax,
  vendorAccrualLines, vendorPayLines, type TdsSection, type VendorCategory,
} from "@/lib/ap-rules";
import { isGstin } from "@/lib/books";
import { query } from "@/lib/db";
import { cashKey } from "@/lib/ledger";
import { postJournal } from "@/lib/postings";
import { sendPayout } from "@/lib/providers";
import { isIfsc, isPan, todayIST } from "@/lib/rules";
import { getStore, viewStoreId, writeStoreId } from "@/lib/scope";
import { audit, fail } from "@/lib/server";

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
const num = (form: FormData, k: string) => Number(String(form.get(k) ?? "0").replace(/,/g, ""));

function back(saved = "1") {
  revalidatePath("/app/vendors");
  redirect(`/app/vendors?saved=${saved}`);
}

export async function saveVendor(form: FormData) {
  const user = await requireUser(BOOKS);
  const path = "/app/vendors";
  const name = text(form, "name", 80);
  const category = text(form, "category", 40) as VendorCategory;
  if (!name) fail(path, "Enter the vendor name.");
  if (!VENDOR_CATEGORIES.includes(category)) fail(path, "Choose a vendor category.");
  const gstin = text(form, "gstin", 15).toUpperCase();
  if (gstin && !isGstin(gstin)) fail(path, "That GSTIN is not valid.");
  const pan = text(form, "pan", 10).toUpperCase();
  if (pan && !isPan(pan)) fail(path, "That PAN is not valid.");
  const ifsc = text(form, "ifsc", 11).toUpperCase();
  if (ifsc && !isIfsc(ifsc)) fail(path, "That IFSC is not valid.");
  const section = (text(form, "tds_section", 8) || "none") as TdsSection;
  if (!TDS_SECTIONS.includes(section)) fail(path, "Choose a TDS section.");
  const rate = text(form, "tds_rate", 8) === "" ? DEFAULT_TDS_RATE[section] : num(form, "tds_rate");
  const hq = text(form, "scope", 8) === "hq";
  const storeId = hq ? null : (await viewStoreId(user) ?? await writeStoreId(user));
  await query(
    `insert into vendors (store_id, name, category, gstin, pan, bank_account, ifsc, tds_section, tds_rate, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [storeId, name, category, gstin, pan, text(form, "bank_account", 20), ifsc, section, rate, user.id],
  );
  await audit(user.id, "Vendor saved", name);
  back();
}

export async function saveBill(form: FormData) {
  const user = await requireUser(BOOKS);
  const path = "/app/vendors";
  const vendorId = Number(form.get("vendor_id"));
  const invoiceNo = text(form, "invoice_no", 40);
  const invoiceOn = text(form, "invoice_on", 10);
  const dueOn = text(form, "due_on", 10);
  const taxable = num(form, "taxable");
  const problem = billProblem({ invoiceNo, invoiceOn, dueOn, taxable });
  if (problem) fail(path, problem);
  const [vendor] = await query<{
    id: number; store_id: number | null; gstin: string; tds_rate: number; category: VendorCategory;
  }>("select id, store_id, gstin, tds_rate::float8 as tds_rate, category from vendors where id = $1 and active", [vendorId]);
  if (!vendor) fail(path, "Choose a vendor.");
  const storeId = vendor.store_id ?? (await viewStoreId(user));
  const store = storeId ? await getStore(storeId) : null;
  const gstRate = num(form, "gst_rate") || 18;
  const tax = billTax({
    taxable, gstRate, buyerGstin: store?.gstin ?? "", vendorGstin: vendor.gstin, tdsRate: Number(vendor.tds_rate),
  });
  await query(
    `insert into vendor_bills (
       vendor_id, store_id, invoice_no, invoice_on, due_on, taxable, cgst, sgst, igst, tds, net_payable, expense_key, note, created_by
     ) values ($1,$2,$3,$4::date,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [vendor.id, storeId, invoiceNo, invoiceOn, dueOn, tax.taxable, tax.cgst, tax.sgst, tax.igst, tax.tds, tax.netPayable,
      CATEGORY_EXPENSE[vendor.category], text(form, "note", 200), user.id],
  );
  await audit(user.id, "Vendor bill recorded", invoiceNo);
  back();
}

export async function approveBill(form: FormData) {
  const user = await requireUser(["owner", "accountant", "area_manager"]);
  const path = "/app/vendors";
  const id = Number(form.get("id"));
  const [bill] = await query<{
    id: number; status: string; store_id: number | null; invoice_on: string; invoice_no: string;
    taxable: number; cgst: number; sgst: number; igst: number; tds: number; net_payable: number; expense_key: string;
  }>(
    `select id, status, store_id, invoice_on::text, invoice_no, taxable::float8 as taxable, cgst::float8 as cgst,
            sgst::float8 as sgst, igst::float8 as igst, tds::float8 as tds, net_payable::float8 as net_payable, expense_key
       from vendor_bills where id = $1`,
    [id],
  );
  if (!bill || bill.status !== "draft") fail(path, "That bill cannot be approved.");
  await postJournal(query, {
    storeId: bill.store_id, date: bill.invoice_on, source: "vendor_bill", sourceId: String(bill.id),
    memo: `Vendor bill ${bill.invoice_no}`, userId: user.id,
    lines: vendorAccrualLines({
      expenseKey: bill.expense_key, taxable: Number(bill.taxable), cgst: Number(bill.cgst), sgst: Number(bill.sgst),
      igst: Number(bill.igst), tds: Number(bill.tds), netPayable: Number(bill.net_payable),
    }),
  });
  await query("update vendor_bills set status = 'approved', approved_by = $2, approved_at = now() where id = $1", [id, user.id]);
  await audit(user.id, "Vendor bill approved", bill.invoice_no);
  back();
}

export async function payBill(form: FormData) {
  const user = await requireUser(["owner", "accountant", "treasury"]);
  const path = "/app/vendors";
  const id = Number(form.get("id"));
  const modeRaw = text(form, "mode", 12);
  const mode = modeRaw === "cash" ? "cash" : modeRaw === "payout" ? "payout" : "bank";
  const [bill] = await query<{
    id: number; status: string; store_id: number | null; invoice_no: string; net_payable: number;
    vendor_id: number;
  }>("select id, status, store_id, invoice_no, net_payable::float8 as net_payable, vendor_id from vendor_bills where id = $1", [id]);
  if (!bill || bill.status !== "approved") fail(path, "Approve the bill before paying it.");
  const [vendor] = await query<{ name: string; bank_account: string; ifsc: string }>(
    "select name, bank_account, ifsc from vendors where id = $1", [bill.vendor_id],
  );
  let utr = text(form, "utr", 40);
  if (mode === "payout") {
    if (!vendor?.bank_account || !vendor.ifsc) fail(path, "Save the vendor bank account and IFSC before a payout.");
    const sent = await sendPayout({
      amount: Math.round(Number(bill.net_payable)), mode: "imps",
      account: vendor.bank_account, ifsc: vendor.ifsc, name: vendor.name, ref: `VB${bill.id}`,
    });
    if (!sent.ok) fail(path, sent.error ?? "The payout did not go through.");
    utr = sent.utr;
  }
  const storeId = bill.store_id ?? (await writeStoreId(user));
  const [bank] = await query<{ id: number }>("select id from bank_accounts where active order by id limit 1");
  const key = mode === "cash" ? cashKey(storeId) : `bank:${bank?.id ?? 1}`;
  await postJournal(query, {
    storeId, date: todayIST(), source: "vendor_pay", sourceId: String(bill.id),
    memo: `Paid vendor bill ${bill.invoice_no}`, userId: user.id,
    lines: vendorPayLines(Number(bill.net_payable), mode === "cash" ? "cash" : "bank", key),
  });
  await query(
    `update vendor_bills set status = 'paid', paid_by = $2, paid_at = now(), pay_mode = $3, pay_utr = $4 where id = $1`,
    [id, user.id, mode, utr],
  );
  await audit(user.id, "Vendor bill paid", bill.invoice_no);
  back();
}
