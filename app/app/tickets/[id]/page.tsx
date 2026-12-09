import Link from "next/link";
import { notFound } from "next/navigation";
import { acceptEstimate, addItem, declineTicket, signTicket, updateCustomer, voidTicket } from "@/app/actions";
import { CustomerFields } from "@/components/CustomerFields";
import { ItemsBlock } from "@/components/ItemsBlock";
import { Notice } from "@/components/Notice";
import { SignaturePad } from "@/components/SignaturePad";
import { SubmitButton } from "@/components/SubmitButton";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";
import { getBrand, getEvents, getItems, getTicket, latestSnapshot, otherTicketsForPhone, snapshotById, type Item } from "@/lib/data";
import { inr, inr2, when } from "@/lib/format";
import { averagePurity, changePercent, stageTotals } from "@/lib/melt";
import { quoteItem, type ItemQuote, type RateConfig } from "@/lib/pricing";

const STATUS_TEXT = {
  draft: "draft",
  melting: "estimate accepted, awaiting melt result",
  signed: "signed",
  declined: "declined",
  void: "void",
} as const;

const signed = (n: number, digits: number, unit: string) => `${n > 0 ? "+" : ""}${n.toFixed(digits)}${unit}`;

export default async function TicketPage({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const ticket = Number.isInteger(id) ? await getTicket(user, id) : null;
  if (!ticket) notFound();
  const { error } = await searchParams;
  const { status } = ticket;
  const canWrite = CAN_WRITE_TICKETS.includes(user.role);
  const melted = ticket.estimate_at !== null;
  const [items, snap, brand, events, samePhone] = await Promise.all([
    getItems(ticket.id),
    // A draft follows today's rates. Everything later uses the rates the customer agreed to.
    status === "draft" ? latestSnapshot() : ticket.snapshot_id ? snapshotById(ticket.snapshot_id) : null,
    getBrand(),
    getEvents(ticket.id),
    otherTicketsForPhone(ticket),
  ]);
  const live = (list: Item[], config: RateConfig | undefined): (ItemQuote | null)[] =>
    list.map((it) => (config ? quoteItem(config, { netWeight: it.net_weight, purity: it.purity }) : null));
  const sum = (qs: (ItemQuote | null)[]) => qs.reduce((s, q) => s + (q?.payout ?? 0), 0);

  const quoteItems = items.filter((it) => it.stage === "quote");
  const meltItems = items.filter((it) => it.stage === "melt");
  const quoteQuotes = status === "draft" ? live(quoteItems, snap?.config) : quoteItems.map((it) => it.calc);
  const meltQuotes = status === "melting" ? live(meltItems, snap?.config) : meltItems.map((it) => it.calc);
  const quoteTotal = status === "draft" ? sum(quoteQuotes) : melted ? ticket.estimate_total ?? 0 : ticket.total ?? sum(quoteQuotes);
  const meltTotal = status === "melting" ? sum(meltQuotes) : ticket.total ?? 0;
  // The figures the customer is being paid on: the melt result once there is one, else the counter quote.
  const finalQuotes = melted ? meltQuotes : quoteQuotes;
  const finalTotal = melted ? meltTotal : quoteTotal;
  const haveFinal = melted ? meltItems.length > 0 : quoteItems.length > 0;
  const marketTotal = finalQuotes.reduce((s, q) => s + (q?.marketValue ?? 0), 0);
  const est = stageTotals(quoteItems, quoteTotal);
  const fin = stageTotals(meltItems, meltTotal);

  return (
    <>
      <Notice error={error} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{ticket.number} <span className="text-base font-medium text-stone-500">({STATUS_TEXT[status]})</span></h1>
          <p className="text-sm text-stone-600">
            {ticket.customer_name} · {ticket.phone} · {ticket.visit_type === "doorstep" ? `Doorstep: ${ticket.address}` : "At the shop"} · {when(ticket.created_at)}
          </p>
        </div>
        {status === "signed" && <a className="btn" href={`/app/tickets/${ticket.id}/slip`} target="_blank">Open slip (PDF)</a>}
      </div>

      {samePhone > 0 && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This phone number is on {samePhone} other ticket{samePhone === 1 ? "" : "s"}.{" "}
          <Link className="font-semibold underline" href={`/app?q=${encodeURIComponent(ticket.phone)}`}>Show them</Link>
        </p>
      )}

      <section className="card mb-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">{melted ? "Estimate before melting" : "Quote"}</h2>
          {snap ? (
            <p className="text-sm text-stone-600">24K rate {inr2(snap.config.marketRate)}/g · rates published {when(snap.created_at)}</p>
          ) : status === "draft" ? (
            <p className="text-sm text-red-700">No rates published yet.</p>
          ) : null}
        </div>
        <ItemsBlock
          items={quoteItems} quotes={quoteQuotes}
          total={quoteItems.length > 0 && snap ? quoteTotal : null}
          totalLabel={melted ? "Estimate accepted by the customer" : "Total payout to customer"}
          removableOn={status === "draft" && canWrite ? ticket.id : undefined}
          empty="No items yet."
        />
        {melted && ticket.estimate_at && (
          <p className="mt-2 text-sm text-stone-600">Estimate accepted and melting agreed {when(ticket.estimate_at)}. These figures can no longer be changed.</p>
        )}
      </section>

      {melted && (
        <section className="card mb-4">
          <h2 className="mb-3 font-semibold">After melting</h2>
          <ItemsBlock
            items={meltItems} quotes={meltQuotes}
            total={meltItems.length > 0 ? meltTotal : null}
            totalLabel="Final payout to customer"
            removableOn={status === "melting" && canWrite ? ticket.id : undefined}
            showStones={false}
            empty="No melt result recorded yet. Weigh and test the melted gold, then enter it below."
          />
          {meltItems.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="mb-1 text-left text-sm font-semibold">Estimate compared with the melt result</caption>
                <thead className="border-b border-stone-200">
                  <tr><th className="th" /><th className="th num">Estimate</th><th className="th num">After melt</th><th className="th num">Change</th></tr>
                </thead>
                <tbody>
                  <tr className="border-b border-stone-100">
                    <th scope="row" className="td text-left font-normal">Weight</th>
                    <td className="td num">{est.weight.toFixed(2)} g</td><td className="td num">{fin.weight.toFixed(2)} g</td>
                    <td className="td num">{signed(changePercent(est.weight, fin.weight), 2, "%")}</td>
                  </tr>
                  <tr className="border-b border-stone-100">
                    <th scope="row" className="td text-left font-normal">Purity</th>
                    <td className="td num">{averagePurity(est).toFixed(2)}%</td><td className="td num">{averagePurity(fin).toFixed(2)}%</td>
                    <td className="td num">{signed(averagePurity(fin) - averagePurity(est), 2, " points")}</td>
                  </tr>
                  <tr className="border-b border-stone-100">
                    <th scope="row" className="td text-left font-normal">Pure gold</th>
                    <td className="td num">{est.fine.toFixed(3)} g</td><td className="td num">{fin.fine.toFixed(3)} g</td>
                    <td className="td num">{signed(changePercent(est.fine, fin.fine), 2, "%")}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="td text-left font-semibold">Payout</th>
                    <td className="td num">{inr(est.payout)}</td><td className="td num font-bold">{inr(fin.payout)}</td>
                    <td className="td num font-semibold">{fin.payout >= est.payout ? "+" : "−"}{inr(Math.abs(fin.payout - est.payout))}</td>
                  </tr>
                </tbody>
              </table>
              <p className="mt-1 text-xs text-stone-500">Both columns use the 24K rate the estimate was accepted at, so the change comes only from the melt.</p>
            </div>
          )}
        </section>
      )}

      {haveFinal && snap && (
        <div className="mb-4 space-y-1 text-sm text-stone-600">
          {user.role === "owner" && marketTotal > 0 && (
            <p className="text-xs text-stone-500">
              Owner only: gold value at market {inr(marketTotal)}, you keep {inr(marketTotal - finalTotal)} ({(((marketTotal - finalTotal) / marketTotal) * 100).toFixed(2)}%) before refiner and costs.
            </p>
          )}
          {finalTotal > 0 && status !== "void" && (
            <p>{finalTotal <= brand.cashLimit ? `Can be paid in cash (limit ${inr(brand.cashLimit)}).` : `Above the cash limit of ${inr(brand.cashLimit)}: pay by bank transfer only.`}</p>
          )}
        </div>
      )}

      {canWrite && (status === "draft" || status === "melting") && (
        <section className="card mb-4">
          <h2 className="mb-3 font-semibold">{status === "melting" ? "Record a melt result" : "Add an item"}</h2>
          <form action={addItem} className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <div className="col-span-2">
              <label className="label" htmlFor="description">Description</label>
              <input className="input" id="description" name="description" required minLength={2} maxLength={80}
                placeholder={status === "melting" ? "Melted bar" : "Chain, bangle, ring"} defaultValue={status === "melting" ? "Melted bar" : ""} />
            </div>
            <div>
              <label className="label" htmlFor="gross_weight">{status === "melting" ? "Weight after melt (g)" : "Gross weight (g)"}</label>
              <input className="input" id="gross_weight" name="gross_weight" type="number" step="0.001" min="0.001" max="5000" inputMode="decimal" required />
            </div>
            {status === "draft" && (
              <div>
                <label className="label" htmlFor="deduct_weight">Stones etc. (g)</label>
                <input className="input" id="deduct_weight" name="deduct_weight" type="number" step="0.001" min="0" max="5000" inputMode="decimal" defaultValue="0" required />
              </div>
            )}
            <div>
              <label className="label" htmlFor="purity">Purity (%)</label>
              <input className="input" id="purity" name="purity" type="number" step="0.01" min="0.01" max="100" inputMode="decimal" required />
            </div>
            <div>
              <label className="label" htmlFor="purity_source">Tested by</label>
              <select className="input" id="purity_source" name="purity_source" defaultValue="xrf">
                <option value="xrf">XRF</option><option value="hallmark">Hallmark</option><option value="touchstone">Touchstone</option>
              </select>
            </div>
            <div className="col-span-2 sm:col-span-6">
              <SubmitButton pendingText="Adding…">{status === "melting" ? "Add melt result" : "Add item"}</SubmitButton>
            </div>
          </form>
        </section>
      )}

      {canWrite && status === "draft" && quoteItems.length > 0 && snap && (
        <section className="card mb-4">
          <h2 className="mb-1 font-semibold">Customer acceptance</h2>
          <p className="mb-3 text-sm text-stone-600">
            Turn the screen to the customer. Buy the items as they are for {inr(quoteTotal)}, or take {inr(quoteTotal)} as an estimate and melt them to fix the final payout.
          </p>
          <form className="space-y-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <input type="hidden" name="snapshot_id" value={snap.id} />
            <input type="hidden" name="total" value={quoteTotal} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="declaration" required className="mt-1 size-4" />
              <span>
                I declare that I am the lawful owner of these items, that they are not stolen or pledged, and that I accept the weights, purity and amount shown above.
                If the items are melted, I understand that melting cannot be undone and that the final payout will be based on the weight and purity after melting, which may be lower than this estimate.
              </span>
            </label>
            <SignaturePad />
            <div className="flex flex-wrap gap-2">
              <SubmitButton formAction={signTicket} pendingText="Saving…">Accept quote and sign</SubmitButton>
              <SubmitButton formAction={acceptEstimate} className="btn-ghost" pendingText="Saving…">Accept as estimate and agree to melting</SubmitButton>
            </div>
          </form>
          <form action={declineTicket} className="mt-4 border-t border-stone-200 pt-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <SubmitButton className="btn-ghost" pendingText="Saving…">Customer declined the quote</SubmitButton>
          </form>
        </section>
      )}

      {canWrite && status === "melting" && snap && (
        <section className="card mb-4">
          <h2 className="mb-1 font-semibold">Final acceptance</h2>
          {meltItems.length === 0 ? (
            <p className="text-sm text-stone-600">Record the weight and purity after melting to work out the final payout.</p>
          ) : (
            <>
              <p className="mb-3 text-sm text-stone-600">
                Turn the screen to the customer. The estimate was {inr(quoteTotal)}. After melting, the final payout is {inr(meltTotal)}.
              </p>
              <form action={signTicket} className="space-y-3">
                <input type="hidden" name="ticket_id" value={ticket.id} />
                <input type="hidden" name="snapshot_id" value={snap.id} />
                <input type="hidden" name="total" value={meltTotal} />
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="declaration" required className="mt-1 size-4" />
                  <span>I have seen the weight and purity of my gold after melting. I accept the final payout of {inr(meltTotal)} in place of the estimate of {inr(quoteTotal)}.</span>
                </label>
                <SignaturePad />
                <SubmitButton pendingText="Saving…">Accept final payout and sign</SubmitButton>
              </form>
            </>
          )}
          <form action={declineTicket} className="mt-4 border-t border-stone-200 pt-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <p className="mb-2 text-sm text-stone-600">If the customer does not accept, the melted gold goes back to them and the ticket is closed.</p>
            <SubmitButton className="btn-ghost" pendingText="Saving…">Customer declined the final payout</SubmitButton>
          </form>
        </section>
      )}

      {(ticket.estimate_signature || ticket.signature) && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Signatures</h2>
          <div className="flex flex-wrap gap-6">
            {ticket.estimate_signature && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ticket.estimate_signature} alt="Customer signature on the estimate" className="max-w-xs rounded border border-stone-200" />
                <figcaption className="mt-1 text-xs text-stone-600">Estimate and melting agreed {ticket.estimate_at ? when(ticket.estimate_at) : ""}</figcaption>
              </figure>
            )}
            {ticket.signature && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ticket.signature} alt="Customer signature on the final payout" className="max-w-xs rounded border border-stone-200" />
                <figcaption className="mt-1 text-xs text-stone-600">{melted ? "Final payout" : "Quote"} accepted {ticket.signed_at ? when(ticket.signed_at) : ""}</figcaption>
              </figure>
            )}
          </div>
          {status === "signed" && <p className="mt-2 text-sm text-stone-600">Payout is not recorded yet. Payment and KYC capture arrive in the next stage.</p>}
        </section>
      )}

      {canWrite && status === "draft" && (
        <details className="card mb-4">
          <summary className="cursor-pointer font-semibold">Edit customer details</summary>
          <form action={updateCustomer} className="mt-3 max-w-lg space-y-4">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <CustomerFields values={{ customer_name: ticket.customer_name, phone: ticket.phone, source: ticket.source, visit_type: ticket.visit_type, address: ticket.address }} />
            <SubmitButton pendingText="Saving…">Save customer details</SubmitButton>
          </form>
        </details>
      )}

      {user.role === "owner" && status === "draft" && (
        <details className="card mb-4">
          <summary className="cursor-pointer font-semibold">Void this ticket</summary>
          <form action={voidTicket} className="mt-3 flex max-w-lg flex-wrap items-end gap-2">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <div className="min-w-48 flex-1">
              <label className="label" htmlFor="reason">Reason</label>
              <input className="input" id="reason" name="reason" required minLength={3} maxLength={200} placeholder="Test entry, duplicate, entered by mistake" />
            </div>
            <SubmitButton className="btn-ghost" pendingText="Voiding…">Void ticket</SubmitButton>
          </form>
          <p className="mt-2 text-xs text-stone-500">A voided ticket stays in the list for the record but can no longer be used.</p>
        </details>
      )}

      {events.length > 0 && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">History</h2>
          <ol className="space-y-1 text-sm">
            {events.map((e) => (
              <li key={e.id}>
                <span className="text-stone-500">{when(e.created_at)} · {e.user_name ?? "System"}:</span> {e.action}{e.detail ? ` (${e.detail})` : ""}
              </li>
            ))}
          </ol>
        </section>
      )}
      <Link href="/app" className="text-sm text-amber-800 underline">Back to tickets</Link>
    </>
  );
}
