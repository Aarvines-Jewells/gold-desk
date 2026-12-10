import Link from "next/link";
import { Notice } from "@/components/Notice";
import { requireUser } from "@/lib/auth";
import { listInvoices } from "@/lib/books-data";
import { getBrand } from "@/lib/data";
import { inr2, when } from "@/lib/format";

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser(["owner", "manager", "accountant"]);
  const [{ error }, invoices, brand] = await Promise.all([searchParams, listInvoices(), getBrand()]);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">GST invoices</h1>
      <p className="mb-4 text-sm text-stone-600">
        Sale invoices for melted gold are issued from a lot. Exchange invoices are issued from a signed ticket. Buying old gold from a customer has no GST and stays on the purchase voucher.
      </p>
      <Notice error={error} />
      {(!brand.gstin || !brand.gstConfirmed) && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          GST invoices are switched off. The owner adds the GSTIN and ticks the CA confirmation in Settings to switch them on.
        </p>
      )}
      {invoices.length === 0 ? <p className="card text-sm text-stone-500">No invoices yet.</p> : (
        <ul className="space-y-2">
          {invoices.map((v) => (
            <li key={v.id} className={`card text-sm ${v.status === "cancelled" ? "text-stone-500" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  <a className={`font-semibold text-amber-800 underline ${v.status === "cancelled" ? "line-through" : ""}`} href={`/app/invoices/${v.id}/pdf`} target="_blank">{v.number}</a>
                  {" "}· {v.type === "exchange" ? "Exchange" : "Bullion sale"} · {when(v.created_at)}
                </span>
                <span className="font-semibold tabular-nums">{inr2(v.total)}</span>
              </div>
              <p>
                {v.buyer_name}{v.buyer_gstin ? ` · GSTIN ${v.buyer_gstin}` : ""} ·{" "}
                <Link className="underline" href={v.lot_id ? `/app/lots/${v.lot_id}` : `/app/tickets/${v.ticket_id}`}>{v.ref}</Link>
              </p>
              <p className="text-stone-600">
                Taxable {inr2(v.taxable)} · {v.igst > 0 ? `IGST ${inr2(v.igst)}` : `CGST ${inr2(v.cgst)} + SGST ${inr2(v.sgst)}`}
                {v.type === "exchange" ? ` · old gold ${inr2(v.old_gold_credit)} taken off · customer pays ${inr2(v.payable)}` : ""}
              </p>
              {v.status === "cancelled" && <p>Cancelled: {v.cancel_reason}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
