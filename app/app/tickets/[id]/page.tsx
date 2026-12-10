import Link from "next/link";
import { notFound } from "next/navigation";
import { acceptEstimate, addItem, approveVariance, declineTicket, reviewFlags, saveFlags, signTicket, updateCustomer } from "@/app/actions";
import { CustomerFields } from "@/components/CustomerFields";
import { ItemsBlock } from "@/components/ItemsBlock";
import { KycCard } from "@/components/KycCard";
import { PayoutCard } from "@/components/PayoutCard";
import { VoidForm } from "@/components/VoidForm";
import { Notice } from "@/components/Notice";
import { SignaturePad } from "@/components/SignaturePad";
import { SubmitButton } from "@/components/SubmitButton";
import { CAN_PAY, CAN_WRITE_TICKETS, SENIOR, requireUser } from "@/lib/auth";
import {
  cashPaid, earlierKyc, getBrand, getEvents, getItems, getKyc, getPayments, getTicket, holdNames, latestSnapshot,
  otherTicketsForPhone, snapshotById, type Item,
} from "@/lib/data";
import { query } from "@/lib/db";
import { inr, inr2, when } from "@/lib/format";
import { averagePurity, changePercent, stageTotals } from "@/lib/melt";
import { quoteItem, type ItemQuote, type RateConfig } from "@/lib/pricing";
import { FLAGS, fineDropPercent, kycMissing, sameName, signBlockers, type Flag } from "@/lib/rules";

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
  const senior = SENIOR.includes(user.role);
  const [items, snap, brand, events, samePhone, kyc, payments, held] = await Promise.all([
    getItems(ticket.id),
    // A draft follows today's rates. Everything later uses the rates the customer agreed to.
    status === "draft" ? latestSnapshot() : ticket.snapshot_id ? snapshotById(ticket.snapshot_id) : null,
    getBrand(),
    getEvents(ticket.id),
    otherTicketsForPhone(ticket),
    getKyc(ticket.id),
    status === "signed" ? getPayments(ticket.id) : [],
    holdNames(),
  ]);
  const earlier = !kyc && (status === "draft" || status === "signed") ? await earlierKyc(ticket) : null;
  const kycDone = kycMissing(kyc).length === 0;
  const cash = status === "signed" ? await cashPaid(query, ticket.phone, kyc?.id_number ?? null) : { today: 0, total: 0 };
  const nameOnHold = held.some((n) => sameName(n, ticket.customer_name) || (kyc !== null && sameName(n, kyc.legal_name)));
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
  const drop = fineDropPercent(est.fine, fin.fine);
  const needsVarianceApproval = status === "melting" && meltItems.length > 0 && drop > brand.varianceLimit && ticket.variance_approved_by === null;
  // Everything that still stands between the customer and a signature.
  const blockers = signBlockers({
    kyc, total: finalTotal, panGate: brand.panGate, flags: ticket.flags, flagsReviewed: ticket.flags_reviewed_by !== null,
    melt: status === "melting" ? { dropPercent: drop, threshold: brand.varianceLimit, approved: ticket.variance_approved_by !== null } : undefined,
  });
  const blockerNote = (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      <p className="font-semibold">The customer cannot sign yet:</p>
      <ul className="ml-5 list-disc">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
    </div>
  );
  const statusText = status === "signed" ? (ticket.paid >= (ticket.total ?? 0) ? "signed and paid" : "signed, payment due") : STATUS_TEXT[status];

  return (
    <>
      <Notice error={error} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{ticket.number} <span className="text-base font-medium text-stone-500">({statusText})</span></h1>
          <p className="text-sm text-stone-600">
            {ticket.customer_name} · {ticket.phone} · {ticket.visit_type === "doorstep" ? `Doorstep: ${ticket.address}` : "At the shop"} · {when(ticket.created_at)}
          </p>
        </div>
        {status === "signed" && <a className="btn" href={`/app/tickets/${ticket.id}/slip`} target="_blank">Open voucher (PDF)</a>}
      </div>

      {samePhone > 0 && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This phone number is on {samePhone} other ticket{samePhone === 1 ? "" : "s"}.{" "}
          <Link className="font-semibold underline" href={`/app?q=${encodeURIComponent(ticket.phone)}`}>Show them</Link>
        </p>
      )}

      {nameOnHold && (
        <p role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900">
          A person with this name is on the hold list. Check the ID carefully and ask the owner before buying.
        </p>
      )}

      {status !== "void" && status !== "declined" || kyc ? (
        <KycCard ticket={ticket} kyc={kyc} earlier={earlier} canWrite={canWrite} senior={senior} />
      ) : null}

      {(status === "draft" && canWrite) || ticket.flags.length > 0 ? (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Red-flag check</h2>
          {ticket.flags.length > 0 && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
              <p className="font-semibold">Recorded: {ticket.flags.map((f) => FLAGS[f as Flag] ?? f).join(", ")}</p>
              {ticket.flag_note && <p>{ticket.flag_note}</p>}
              <p className="mt-1">{ticket.flags_reviewed_by ? `Reviewed and allowed: ${ticket.flags_review_note}` : "Waiting for the owner or a manager to review."}</p>
            </div>
          )}
          {status === "draft" && canWrite && (
            <details open={false}>
              <summary className="cursor-pointer text-sm font-medium text-amber-800">{ticket.flags.length > 0 ? "Change the red flags" : "Something looks wrong? Record it here"}</summary>
              <form action={saveFlags} className="mt-3 space-y-3">
                <input type="hidden" name="ticket_id" value={ticket.id} />
                <div className="grid gap-2 sm:grid-cols-2">
                  {Object.entries(FLAGS).map(([k, label]) => (
                    <label key={k} className="flex items-start gap-2 text-sm">
                      <input type="checkbox" name={`flag_${k}`} className="mt-1 size-4" defaultChecked={ticket.flags.includes(k)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                <div>
                  <label className="label" htmlFor="flag_note">What you noticed</label>
                  <input className="input" id="flag_note" name="flag_note" maxLength={300} defaultValue={ticket.flag_note ?? ""} />
                </div>
                <SubmitButton className="btn-ghost" pendingText="Saving…">Save red flags</SubmitButton>
              </form>
            </details>
          )}
          {status === "draft" && senior && ticket.flags.length > 0 && !ticket.flags_reviewed_by && (
            <form action={reviewFlags} className="mt-3 flex flex-wrap items-end gap-2 border-t border-stone-200 pt-3">
              <input type="hidden" name="ticket_id" value={ticket.id} />
              <div className="min-w-48 flex-1">
                <label className="label" htmlFor="review_note">What you checked before allowing this purchase</label>
                <input className="input" id="review_note" name="review_note" required minLength={5} maxLength={300} />
              </div>
              <SubmitButton pendingText="Saving…">Allow the purchase</SubmitButton>
            </form>
          )}
        </section>
      ) : null}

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
          {meltItems.length > 0 && drop > brand.varianceLimit && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="font-semibold">Pure gold fell {drop.toFixed(2)}% in the melt, above the {brand.varianceLimit}% limit.</p>
              {ticket.variance_approved_by ? (
                <p>Approved: {ticket.variance_note}</p>
              ) : (
                <p>Take a second reading with a different member of staff. The owner or a manager must approve before the customer can sign.</p>
              )}
              {needsVarianceApproval && senior && (
                <form action={approveVariance} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="ticket_id" value={ticket.id} />
                  <div className="min-w-48 flex-1">
                    <label className="label" htmlFor="variance_note">Why this loss is accepted</label>
                    <input className="input" id="variance_note" name="variance_note" required minLength={5} maxLength={300} placeholder="Second XRF reading by another person matched" />
                  </div>
                  <SubmitButton pendingText="Saving…">Approve the melt loss</SubmitButton>
                </form>
              )}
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
          {finalTotal > 0 && (status === "draft" || status === "melting") && (
            <p>At most {inr(brand.cashLimit)} can be paid in cash to one customer in a day. {finalTotal > brand.cashLimit ? "The rest of this payout goes by UPI or bank transfer." : ""}</p>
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
          {blockers.length > 0 ? blockerNote : (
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
          )}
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
              {blockers.length > 0 ? blockerNote : (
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
              )}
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
        </section>
      )}

      {status === "signed" && (
        <PayoutCard
          ticket={ticket} payments={payments} kycName={kycDone && kyc ? kyc.legal_name : null}
          cashRoom={Math.max(0, brand.cashLimit - cash.today)} cashLimit={brand.cashLimit} cashTotal={cash.total} pmlaCash={brand.pmlaCash}
          canPay={CAN_PAY.includes(user.role)} isOwner={user.role === "owner"}
        />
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
          <VoidForm ticketId={ticket.id} number={ticket.number} />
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
