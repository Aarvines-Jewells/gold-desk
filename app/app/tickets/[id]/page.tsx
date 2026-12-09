import Link from "next/link";
import { notFound } from "next/navigation";
import { addItem, declineTicket, removeItem, signTicket } from "@/app/actions";
import { Notice } from "@/components/Notice";
import { SignaturePad } from "@/components/SignaturePad";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";
import { getBrand, getItems, getTicket, latestSnapshot, snapshotById } from "@/lib/data";
import { inr, inr2, when } from "@/lib/format";
import { describeRule, quoteItem, type ItemQuote } from "@/lib/pricing";

export default async function TicketPage({
  params, searchParams,
}: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const ticket = Number.isInteger(id) ? await getTicket(user, id) : null;
  if (!ticket) notFound();
  const { error } = await searchParams;
  const isDraft = ticket.status === "draft";
  const canEdit = isDraft && CAN_WRITE_TICKETS.includes(user.role);
  const [items, snap, brand] = await Promise.all([
    getItems(ticket.id),
    isDraft ? latestSnapshot() : ticket.snapshot_id ? snapshotById(ticket.snapshot_id) : null,
    getBrand(),
  ]);
  // Draft: live quote on today's rates. Closed: the figures frozen at signing.
  const quotes: (ItemQuote | null)[] = items.map((it) =>
    isDraft ? (snap ? quoteItem(snap.config, { netWeight: it.net_weight, purity: it.purity }) : null) : it.calc,
  );
  const total = isDraft ? quotes.reduce((s, q) => s + (q?.payout ?? 0), 0) : ticket.total ?? 0;
  const marketTotal = quotes.reduce((s, q) => s + (q?.marketValue ?? 0), 0);

  return (
    <>
      <Notice error={error} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{ticket.number} <span className="text-base font-medium text-stone-500">({ticket.status})</span></h1>
          <p className="text-sm text-stone-600">
            {ticket.customer_name} · {ticket.phone} · {ticket.visit_type === "doorstep" ? `Doorstep: ${ticket.address}` : "At the shop"} · {when(ticket.created_at)}
          </p>
        </div>
        {ticket.status === "signed" && <a className="btn" href={`/app/tickets/${ticket.id}/slip`} target="_blank">Open slip (PDF)</a>}
      </div>

      <section className="card mb-4">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Quote</h2>
          {snap ? (
            <p className="text-sm text-stone-600">24K rate {inr2(snap.config.marketRate)}/g · rates published {when(snap.created_at)}</p>
          ) : (
            <p className="text-sm text-red-700">No rates published yet.</p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-stone-200">
              <tr>
                <th className="th">Item</th><th className="th num">Gross g</th><th className="th num">Stones g</th>
                <th className="th num">Net g</th><th className="th num">Purity %</th><th className="th">Paid as</th>
                <th className="th num">Rate/g</th><th className="th num">Payout</th>{canEdit && <th className="th" />}
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && <tr><td className="td text-stone-500" colSpan={9}>No items yet.</td></tr>}
              {items.map((it, i) => {
                const q = quotes[i];
                return (
                  <tr key={it.id} className="border-b border-stone-100">
                    <td className="td">{it.description}<br /><span className="text-xs text-stone-500">tested by {it.purity_source}</span></td>
                    <td className="td num">{it.gross_weight.toFixed(2)}</td>
                    <td className="td num">{it.deduct_weight.toFixed(2)}</td>
                    <td className="td num font-semibold">{it.net_weight.toFixed(2)}</td>
                    <td className="td num">{it.purity.toFixed(2)}</td>
                    <td className="td">{q ? <>{q.bandKarat}K<br /><span className="text-xs text-stone-500">{describeRule(q.rule)}</span></> : ""}</td>
                    <td className="td num">{q ? inr2(q.ratePerGram) : ""}</td>
                    <td className="td num font-semibold">{q ? inr(q.payout) : ""}</td>
                    {canEdit && (
                      <td className="td">
                        <form action={removeItem}>
                          <input type="hidden" name="ticket_id" value={ticket.id} />
                          <input type="hidden" name="item_id" value={it.id} />
                          <button className="text-sm text-red-700 underline" aria-label={`Remove ${it.description}`}>Remove</button>
                        </form>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {items.length > 0 && snap && (
              <tfoot>
                <tr>
                  <td className="td font-semibold" colSpan={7}>Total payout to customer</td>
                  <td className="td num text-lg font-bold text-amber-800">{inr(total)}</td>
                  {canEdit && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {user.role === "owner" && items.length > 0 && snap && marketTotal > 0 && (
          <p className="mt-2 text-xs text-stone-500">
            Owner only: gold value at market {inr(marketTotal)}, you keep {inr(marketTotal - total)} ({(((marketTotal - total) / marketTotal) * 100).toFixed(2)}%) before refiner and costs.
          </p>
        )}
        {total > 0 && (
          <p className="mt-2 text-sm text-stone-600">
            {total <= brand.cashLimit ? `Can be paid in cash (limit ${inr(brand.cashLimit)}).` : `Above the cash limit of ${inr(brand.cashLimit)}: pay by bank transfer only.`}
          </p>
        )}
      </section>

      {canEdit && (
        <section className="card mb-4">
          <h2 className="mb-3 font-semibold">Add an item</h2>
          <form action={addItem} className="grid grid-cols-2 gap-3 sm:grid-cols-6">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <div className="col-span-2">
              <label className="label" htmlFor="description">Description</label>
              <input className="input" id="description" name="description" required maxLength={80} placeholder="Chain, bangle, ring" />
            </div>
            <div>
              <label className="label" htmlFor="gross_weight">Gross weight (g)</label>
              <input className="input" id="gross_weight" name="gross_weight" type="number" step="0.001" min="0.001" inputMode="decimal" required />
            </div>
            <div>
              <label className="label" htmlFor="deduct_weight">Stones etc. (g)</label>
              <input className="input" id="deduct_weight" name="deduct_weight" type="number" step="0.001" min="0" inputMode="decimal" defaultValue="0" required />
            </div>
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
            <div className="col-span-2 sm:col-span-6"><button className="btn">Add item</button></div>
          </form>
        </section>
      )}

      {canEdit && items.length > 0 && snap && (
        <section className="card mb-4">
          <h2 className="mb-1 font-semibold">Customer acceptance</h2>
          <p className="mb-3 text-sm text-stone-600">Turn the screen to the customer. They are agreeing to sell the items above for {inr(total)}.</p>
          <form action={signTicket} className="space-y-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <input type="hidden" name="snapshot_id" value={snap.id} />
            <input type="hidden" name="total" value={total} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="declaration" required className="mt-1 size-4" />
              <span>I declare that I am the lawful owner of these items, that they are not stolen or pledged, and that I accept the weights, purity and payout shown above.</span>
            </label>
            <SignaturePad />
            <button className="btn">Accept quote and sign</button>
          </form>
          <form action={declineTicket} className="mt-4 border-t border-stone-200 pt-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <button className="btn-ghost">Customer declined the quote</button>
          </form>
        </section>
      )}

      {ticket.status === "signed" && ticket.signature && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Signed {ticket.signed_at ? when(ticket.signed_at) : ""}</h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ticket.signature} alt="Customer signature" className="max-w-xs rounded border border-stone-200" />
          <p className="mt-2 text-sm text-stone-600">Payout is not recorded yet. Payment and KYC capture arrive in the next stage.</p>
        </section>
      )}
      <Link href="/app" className="text-sm text-amber-800 underline">Back to tickets</Link>
    </>
  );
}
