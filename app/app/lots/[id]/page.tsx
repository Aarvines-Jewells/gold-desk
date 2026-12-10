import Link from "next/link";
import { notFound } from "next/navigation";
import { addLotTickets, cancelInvoice, dispatchLot, issueBullionInvoice, removeLotTicket, settleLot } from "@/app/books";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { getLot, invoicesFor, lotPnl, lotTickets, ticketsForLot } from "@/lib/books-data";
import { getBrand } from "@/lib/data";
import { inr, inr2, when } from "@/lib/format";
import { todayIST } from "@/lib/rules";

const STATUS = { open: "open", dispatched: "sent, payment awaited", settled: "settled" } as const;

export default async function LotPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser(SENIOR);
  const id = Number((await params).id);
  const lot = Number.isInteger(id) ? await getLot(id) : null;
  if (!lot) notFound();
  const [{ error }, tickets, invoices, brand, free] = await Promise.all([
    searchParams, lotTickets(lot.id), invoicesFor({ lotId: lot.id }), getBrand(), lot.status === "open" ? ticketsForLot() : [],
  ]);
  const owner = user.role === "owner";
  const pnl = new Map(lotPnl(lot, tickets).map((p) => [p.ticketId, p]));
  const invoice = invoices.find((v) => v.status === "issued");
  const today = todayIST();
  const gap = lot.credited_fine === null ? null : lot.credited_fine - lot.fine;
  const totalPnl = [...pnl.values()].reduce((s, p) => s + p.pnl, 0);
  return (
    <>
      <Notice error={error} />
      <h1 className="text-xl font-bold">{lot.number} <span className="text-base font-medium text-stone-500">({STATUS[lot.status]})</span></h1>
      <p className="mb-4 text-sm text-stone-600">
        {lot.tickets} ticket{lot.tickets === 1 ? "" : "s"} · {lot.fine.toFixed(3)} g pure gold · paid to customers {inr(lot.payout)} · started {when(lot.created_at)} by {lot.created_by_name}
      </p>

      <section className="card mb-4">
        <h2 className="mb-2 font-semibold">Tickets in this lot</h2>
        {tickets.length === 0 ? <p className="text-sm text-stone-500">No tickets yet.</p> : (
          <ul className="divide-y divide-stone-200 text-sm">
            {tickets.map((t) => {
              const p = pnl.get(t.ticket_id);
              return (
                <li key={t.ticket_id} className="py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span><Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${t.ticket_id}`}>{t.number}</Link> · {t.customer_name}</span>
                    <span className="tabular-nums">{t.fine.toFixed(3)} g · paid {inr(t.payout)}</span>
                  </div>
                  {owner && p && (
                    <p className="text-stone-600">Owner only: sold for {inr2(p.proceeds)}, costs {inr2(p.costs)}, realised {p.pnl >= 0 ? "profit" : "loss"} <span className="font-semibold">{inr2(Math.abs(p.pnl))}</span></p>
                  )}
                  {lot.status === "open" && (
                    <form action={removeLotTicket} className="mt-1">
                      <input type="hidden" name="lot_id" value={lot.id} /><input type="hidden" name="ticket_id" value={t.ticket_id} />
                      <button className="text-xs text-stone-600 underline">Take out of this lot</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {lot.status === "open" && free.length > 0 && (
          <form action={addLotTickets} className="mt-3 border-t border-stone-200 pt-3 text-sm">
            <input type="hidden" name="lot_id" value={lot.id} />
            <p className="mb-2 font-medium">Add paid tickets</p>
            {free.map((t) => (
              <label key={t.id} className="mb-1 flex items-start gap-2">
                <input type="checkbox" name="ticket" value={t.id} className="mt-1 size-4" />
                <span>{t.number} · {t.customer_name} · {t.fine.toFixed(3)} g</span>
              </label>
            ))}
            <SubmitButton className="btn-ghost mt-2" pendingText="Saving…">Add to lot</SubmitButton>
          </form>
        )}
      </section>

      {lot.status === "open" && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Send to the refiner or buyer</h2>
          <form action={dispatchLot} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="lot_id" value={lot.id} />
            <div><label className="label" htmlFor="dispatch_to">Refiner or buyer</label><input className="input" id="dispatch_to" name="dispatch_to" required minLength={3} maxLength={80} /></div>
            <div><label className="label" htmlFor="refiner_gstin">Their GSTIN</label><input className="input uppercase" id="refiner_gstin" name="refiner_gstin" maxLength={15} autoComplete="off" /></div>
            <div><label className="label" htmlFor="dispatch_date">Handed over on</label><input className="input" id="dispatch_date" name="dispatch_date" type="date" required max={today} defaultValue={today} /></div>
            <p className="text-xs text-stone-500 sm:col-span-3">Once sent, tickets can no longer be added to or taken out of this lot.</p>
            <div className="sm:col-span-3"><SubmitButton pendingText="Saving…">Mark as sent</SubmitButton></div>
          </form>
        </section>
      )}

      {lot.status !== "open" && (
        <section className="card mb-4 text-sm">
          <h2 className="mb-2 font-semibold">Dispatch and result</h2>
          <p>Sent to <span className="font-medium">{lot.dispatch_to}</span>{lot.refiner_gstin ? ` (GSTIN ${lot.refiner_gstin})` : ""} on {lot.dispatch_date}.</p>
          {lot.credited_fine !== null && gap !== null && (
            <p className={Math.abs(gap) >= 0.001 && gap < 0 ? "font-semibold text-red-800" : ""}>
              Refiner credited {lot.credited_fine.toFixed(3)} g against {lot.fine.toFixed(3)} g sent: {gap >= 0 ? "+" : ""}{gap.toFixed(3)} g ({((gap / lot.fine) * 100).toFixed(2)}%).
            </p>
          )}
          {lot.sale_value !== null && (
            <p>Sale value {inr2(lot.sale_value)} + GST {inr2(lot.gst_amount ?? 0)} · refiner charges {inr2(lot.charges)} · other costs {inr2(lot.other_costs)}{lot.payment_date ? ` · paid on ${lot.payment_date}` : ""}</p>
          )}
          {owner && lot.status === "settled" && (
            <p className="mt-1">Owner only: realised {totalPnl >= 0 ? "profit" : "loss"} on this lot <span className="font-semibold">{inr2(Math.abs(totalPnl))}</span> ({lot.sale_value ? ((totalPnl / lot.sale_value) * 100).toFixed(2) : "0"}% of the sale value).</p>
          )}
        </section>
      )}

      {lot.status !== "open" && (
        <section className="card mb-4" id="invoice">
          <h2 className="mb-2 font-semibold">Sale invoice</h2>
          {invoices.map((v) => (
            <div key={v.id} className={`mb-3 rounded-lg border border-stone-200 p-3 text-sm ${v.status === "cancelled" ? "text-stone-500" : ""}`}>
              <p><span className={`font-semibold ${v.status === "cancelled" ? "line-through" : ""}`}>Invoice {v.number}</span> · {when(v.created_at)} · {v.created_by_name}</p>
              <p>{v.buyer_name} · {v.weight?.toFixed(3)} g · {inr2(v.taxable)} + GST {inr2(v.cgst + v.sgst + v.igst)} ({v.igst > 0 ? "IGST" : "CGST + SGST"}) = {inr2(v.total)}</p>
              {v.status === "cancelled" ? <p>Cancelled: {v.cancel_reason}</p> : (
                <div className="mt-1 flex flex-wrap items-start gap-4">
                  <a className="text-amber-800 underline" href={`/app/invoices/${v.id}/pdf`} target="_blank">Open invoice (PDF)</a>
                  {owner && (
                    <details>
                      <summary className="cursor-pointer text-xs text-stone-600">Cancel this invoice</summary>
                      <form action={cancelInvoice} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="invoice_id" value={v.id} /><input type="hidden" name="back" value={`/app/lots/${lot.id}`} />
                        <div><label className="label" htmlFor={`cx${v.id}`}>Reason</label><input className="input" id={`cx${v.id}`} name="reason" required minLength={5} maxLength={300} /></div>
                        <SubmitButton className="btn-ghost" pendingText="Saving…">Cancel invoice</SubmitButton>
                      </form>
                    </details>
                  )}
                </div>
              )}
            </div>
          ))}
          {!invoice && (!brand.gstin || !brand.gstConfirmed ? (
            <p className="text-sm text-stone-600">To issue the sale invoice here, the owner adds the GSTIN and switches on GST invoices in Settings.</p>
          ) : (
            <form action={issueBullionInvoice} className="grid gap-3 sm:grid-cols-3">
              <input type="hidden" name="lot_id" value={lot.id} />
              <div><label className="label" htmlFor="buyer_name">Buyer</label><input className="input" id="buyer_name" name="buyer_name" required minLength={3} maxLength={80} defaultValue={lot.dispatch_to ?? ""} /></div>
              <div><label className="label" htmlFor="buyer_gstin">Buyer&apos;s GSTIN</label><input className="input uppercase" id="buyer_gstin" name="buyer_gstin" required maxLength={15} autoComplete="off" defaultValue={lot.refiner_gstin ?? ""} /></div>
              <div><label className="label" htmlFor="buyer_address">Buyer&apos;s address</label><input className="input" id="buyer_address" name="buyer_address" required minLength={10} maxLength={200} /></div>
              <div><label className="label" htmlFor="inv_description">What is sold</label><input className="input" id="inv_description" name="description" required maxLength={120} defaultValue="Gold bar from melted old gold" /></div>
              <div><label className="label" htmlFor="inv_weight">Weight sold (g)</label><input className="input" id="inv_weight" name="weight" type="number" step="0.001" min="0.001" inputMode="decimal" required defaultValue={(lot.credited_fine ?? lot.fine).toFixed(3)} /></div>
              <div><label className="label" htmlFor="inv_taxable">Sale value before GST (Rs)</label><input className="input" id="inv_taxable" name="taxable" type="number" step="0.01" min="1" inputMode="decimal" required defaultValue={lot.sale_value ?? ""} /></div>
              <p className="text-xs text-stone-500 sm:col-span-3">GST of {brand.gstRate}% is charged on the full sale value (HSN {brand.hsnBullion}), not on the margin. The same state pays CGST + SGST; another state pays IGST.</p>
              <div className="sm:col-span-3"><SubmitButton pendingText="Saving…">Issue sale invoice</SubmitButton></div>
            </form>
          ))}
        </section>
      )}

      {lot.status === "dispatched" && (
        <section className="card mb-4" id="settle">
          <h2 className="mb-2 font-semibold">Refiner&apos;s result and payment</h2>
          <form action={settleLot} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="lot_id" value={lot.id} />
            <div><label className="label" htmlFor="credited_fine">Pure gold credited (g)</label><input className="input" id="credited_fine" name="credited_fine" type="number" step="0.001" min="0.001" inputMode="decimal" required defaultValue={lot.credited_fine ?? ""} /></div>
            <div><label className="label" htmlFor="sale_value">Sale value before GST (Rs)</label><input className="input" id="sale_value" name="sale_value" type="number" step="0.01" min="1" inputMode="decimal" required defaultValue={lot.sale_value ?? ""} /></div>
            <div><label className="label" htmlFor="gst_amount">GST on the sale (Rs)</label><input className="input" id="gst_amount" name="gst_amount" type="number" step="0.01" min="0" inputMode="decimal" required defaultValue={lot.gst_amount ?? ""} /></div>
            <div><label className="label" htmlFor="charges">Refiner&apos;s charges (Rs)</label><input className="input" id="charges" name="charges" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={lot.charges} /></div>
            <div><label className="label" htmlFor="other_costs">Other costs: transport, insurance (Rs)</label><input className="input" id="other_costs" name="other_costs" type="number" step="0.01" min="0" inputMode="decimal" defaultValue={lot.other_costs} /></div>
            <div><label className="label" htmlFor="payment_date">Money received on</label><input className="input" id="payment_date" name="payment_date" type="date" max={today} min={lot.dispatch_date ?? undefined} /></div>
            <label className="flex items-start gap-2 text-sm sm:col-span-3">
              <input type="checkbox" name="confirm" className="mt-1 size-4" />
              <span>The money has arrived in the bank. Settle this lot: it cannot be changed afterwards.</span>
            </label>
            <p className="text-xs text-stone-500 sm:col-span-3">Leave the date blank to save the refiner&apos;s figures and settle later. GST is passed on to the government, so it is not counted in the profit.</p>
            <div className="sm:col-span-3"><SubmitButton pendingText="Saving…">Save</SubmitButton></div>
          </form>
        </section>
      )}
      <Link href="/app/lots" className="text-sm text-amber-800 underline">Back to stock and lots</Link>
    </>
  );
}
