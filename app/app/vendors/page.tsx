import Link from "next/link";
import { approveBill, payBill, saveBill, saveVendor } from "@/app/ap";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { BOOKS, requireUser } from "@/lib/auth";
import { agingBucket, agingTotals, DEFAULT_TDS_RATE, TDS_SECTIONS, VENDOR_CATEGORIES } from "@/lib/ap-rules";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export default async function VendorsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(BOOKS);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const day = todayIST();
  const vendors = await query<{
    id: number; name: string; category: string; gstin: string; tds_section: string; tds_rate: number; store: string | null;
  }>(
    `select v.id, v.name, v.category, v.gstin, v.tds_section, v.tds_rate::float8 as tds_rate, s.name as store
       from vendors v left join stores s on s.id = v.store_id
      where v.active and ($1::int is null or v.store_id = $1 or v.store_id is null)
      order by v.name`,
    [storeId],
  );
  const bills = await query<{
    id: number; vendor: string; invoice_no: string; invoice_on: string; due_on: string; taxable: number;
    gst: number; tds: number; net_payable: number; status: string;
  }>(
    `select b.id, v.name as vendor, b.invoice_no, b.invoice_on::text, b.due_on::text, b.taxable::float8 as taxable,
            (b.cgst+b.sgst+b.igst)::float8 as gst, b.tds::float8 as tds, b.net_payable::float8 as net_payable, b.status
       from vendor_bills b join vendors v on v.id = b.vendor_id
      where ($1::int is null or b.store_id = $1 or b.store_id is null)
      order by b.id desc limit 80`,
    [storeId],
  );
  const aging = agingTotals(bills.map((b) => ({ due_on: b.due_on, net_payable: Number(b.net_payable), status: b.status })), day);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Vendors and bills payable</h1>
      <p className="mb-3 text-sm text-stone-600">Record the vendor, approve the bill to post input GST and TDS, then pay by cash, bank or the payout adapter.</p>
      <Notice error={error} saved={saved} />
      <ul className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 text-sm">
        <li className="card p-3"><p className="text-xs text-stone-500">Due</p><p className="font-semibold">{inr(aging.due)}</p></li>
        <li className="card p-3"><p className="text-xs text-stone-500">Overdue 0–15</p><p className="font-semibold">{inr(aging["0-15"])}</p></li>
        <li className="card p-3"><p className="text-xs text-stone-500">Overdue 16–30</p><p className="font-semibold">{inr(aging["16-30"])}</p></li>
        <li className="card p-3"><p className="text-xs text-stone-500">Overdue 30+</p><p className="font-semibold">{inr(aging["30+"])}</p></li>
      </ul>
      <p className="mb-4 text-sm"><Link className="text-amber-800 underline" href="/app/vendors/export">Download purchase / ITC CSV</Link></p>
      <form action={saveVendor} className="card mb-4 grid gap-2 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Vendor master</h2>
        <label className="text-xs">Name<input className="input" name="name" required /></label>
        <label className="text-xs">Category
          <select className="input" name="category">{VENDOR_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}</select>
        </label>
        <label className="text-xs">GSTIN<input className="input" name="gstin" /></label>
        <label className="text-xs">PAN<input className="input" name="pan" /></label>
        <label className="text-xs">Bank account<input className="input" name="bank_account" /></label>
        <label className="text-xs">IFSC<input className="input" name="ifsc" /></label>
        <label className="text-xs">TDS section
          <select className="input" name="tds_section">{TDS_SECTIONS.map((s) => <option key={s} value={s}>{s}{s !== "none" ? ` · ${DEFAULT_TDS_RATE[s]}%` : ""}</option>)}</select>
        </label>
        <label className="text-xs">TDS rate %<input className="input" name="tds_rate" inputMode="decimal" placeholder="default" /></label>
        <label className="text-xs">Scope
          <select className="input" name="scope"><option value="store">This store</option><option value="hq">HQ (all stores)</option></select>
        </label>
        <div className="sm:col-span-2"><SubmitButton className="btn" pendingText="Saving…">Save vendor</SubmitButton></div>
      </form>
      <ul className="mb-4 space-y-1 text-sm">
        {vendors.map((v) => <li key={v.id} className="card">{v.name} · {v.category} · {v.store ?? "HQ"} · TDS {v.tds_section} {v.tds_rate}%</li>)}
      </ul>
      {vendors.length > 0 && (
        <form action={saveBill} className="card mb-4 grid gap-2 sm:grid-cols-2">
          <h2 className="font-semibold sm:col-span-2">Vendor bill</h2>
          <label className="text-xs">Vendor
            <select className="input" name="vendor_id">{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
          </label>
          <label className="text-xs">Invoice number<input className="input" name="invoice_no" required /></label>
          <label className="text-xs">Invoice date<input className="input" type="date" name="invoice_on" defaultValue={day} required /></label>
          <label className="text-xs">Due date<input className="input" type="date" name="due_on" defaultValue={day} required /></label>
          <label className="text-xs">Taxable amount<input className="input" name="taxable" inputMode="decimal" required /></label>
          <label className="text-xs">GST %<input className="input" name="gst_rate" inputMode="decimal" defaultValue={18} /></label>
          <label className="text-xs sm:col-span-2">Note<input className="input" name="note" /></label>
          <div className="sm:col-span-2"><SubmitButton className="btn" pendingText="Saving…">Record bill</SubmitButton></div>
        </form>
      )}
      <ul className="space-y-2 text-sm">
        {bills.map((b) => (
          <li key={b.id} className="card">
            <p className="font-semibold">{b.vendor} · {b.invoice_no} · {b.status}</p>
            <p>Due {b.due_on} · {agingBucket(b.due_on, day)} · taxable {inr(b.taxable)} · GST {inr(b.gst)} · TDS {inr(b.tds)} · payable {inr(b.net_payable)}</p>
            {b.status === "draft" && (user.role === "owner" || user.role === "accountant" || user.role === "area_manager") && (
              <form action={approveBill} className="mt-2"><input type="hidden" name="id" value={b.id} /><SubmitButton className="btn" pendingText="Posting…">Approve and post journal</SubmitButton></form>
            )}
            {b.status === "approved" && (
              <form action={payBill} className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="id" value={b.id} />
                <select className="input" name="mode"><option value="bank">Bank</option><option value="cash">Cash</option><option value="payout">RazorpayX / Cashfree</option></select>
                <input className="input" name="utr" placeholder="UTR if paid by hand" />
                <SubmitButton className="btn" pendingText="Paying…">Pay bill</SubmitButton>
              </form>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
