import { cancelInvoice, issueExchangeInvoice } from "@/app/books";
import type { Invoice } from "@/lib/books-data";
import { inr, inr2, when } from "@/lib/format";
import { SubmitButton } from "./SubmitButton";

/** Old gold set against new jewellery: GST on the full value of the new piece, then the old gold comes off. */
export function ExchangeCard({ ticketId, invoices, owed, canIssue, ready, isOwner, gstRate }: {
  ticketId: number; invoices: Invoice[]; owed: number; canIssue: boolean; ready: string | null; isOwner: boolean; gstRate: number;
}) {
  if (invoices.length === 0 && !(canIssue && owed > 0)) return null;
  return (
    <section className="card mb-4" id="exchange">
      <h2 className="mb-2 font-semibold">Exchange for new jewellery</h2>
      {invoices.map((v) => (
        <div key={v.id} className={`mb-3 rounded-lg border border-stone-200 p-3 text-sm ${v.status === "cancelled" ? "text-stone-500" : ""}`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className={`font-semibold ${v.status === "cancelled" ? "line-through" : ""}`}>Invoice {v.number}</span>
            <span className="text-xs text-stone-500">{when(v.created_at)} · {v.created_by_name}</span>
          </div>
          <p>{v.description}: {inr2(v.taxable)} + GST {inr2(v.cgst + v.sgst + v.igst)} = {inr2(v.total)}</p>
          <p>Old gold taken off {inr(v.old_gold_credit)} · <span className="font-semibold">customer pays {inr2(v.payable)}</span></p>
          {v.status === "cancelled"
            ? <p>Cancelled {v.cancelled_at ? when(v.cancelled_at) : ""}: {v.cancel_reason}</p>
            : (
              <div className="mt-1 flex flex-wrap items-start gap-4">
                <a className="text-amber-800 underline" href={`/app/invoices/${v.id}/pdf`} target="_blank">Open invoice (PDF)</a>
                {isOwner && (
                  <details>
                    <summary className="cursor-pointer text-xs text-stone-600">Cancel this invoice</summary>
                    <form action={cancelInvoice} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="invoice_id" value={v.id} />
                      <input type="hidden" name="back" value={`/app/tickets/${ticketId}`} />
                      <div><label className="label" htmlFor={`cx${v.id}`}>Reason</label><input className="input" id={`cx${v.id}`} name="reason" required minLength={5} maxLength={300} /></div>
                      <SubmitButton className="btn-ghost" pendingText="Saving…">Cancel invoice</SubmitButton>
                    </form>
                    <p className="mt-1 text-xs text-stone-500">The old gold value goes back to being owed to the customer.</p>
                  </details>
                )}
              </div>
            )}
        </div>
      ))}
      {canIssue && owed > 0 && (ready ? (
        <p className="text-sm text-stone-600">{ready}</p>
      ) : (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-amber-800">The customer is taking new jewellery instead of money</summary>
          <form action={issueExchangeInvoice} className="mt-3 grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="ticket_id" value={ticketId} />
            <div className="sm:col-span-3"><label className="label" htmlFor="x_description">New piece</label><input className="input" id="x_description" name="description" required minLength={3} maxLength={120} placeholder="22K gold bangle, 14.2 g" /></div>
            <div><label className="label" htmlFor="x_value">Value before GST (Rs)</label><input className="input" id="x_value" name="value" type="number" min="1" step="0.01" inputMode="decimal" required /></div>
            <div><label className="label" htmlFor="x_weight">Weight (g, optional)</label><input className="input" id="x_weight" name="weight" type="number" min="0.001" step="0.001" inputMode="decimal" /></div>
            <p className="text-xs text-stone-500 sm:col-span-3">
              GST of {gstRate}% is charged on the full value of the new piece. Then up to {inr(owed)} of old gold is taken off, and the customer pays the rest.
              If the old gold is worth more than the new piece, the balance stays owed on this ticket and is paid in the usual way.
            </p>
            <div className="sm:col-span-3"><SubmitButton pendingText="Saving…">Issue exchange invoice</SubmitButton></div>
          </form>
        </details>
      ))}
    </section>
  );
}
