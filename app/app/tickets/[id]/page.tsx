import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { acceptEstimate, approveVariance, declineTicket, holdRate, releaseHold, reviewFlags, saveFlags, signTicket, updateCustomer } from "@/app/actions";
import { VisitForm } from "@/components/VisitForm";
import { CustomerFields } from "@/components/CustomerFields";
import { CustodyCard } from "@/components/CustodyCard";
import { DisputeCard } from "@/components/DisputeCard";
import { ExchangeCard } from "@/components/ExchangeCard";
import { ItemForm } from "@/components/ItemForm";
import { ItemsBlock } from "@/components/ItemsBlock";
import { KycCard } from "@/components/KycCard";
import { PayoutCard } from "@/components/PayoutCard";
import { VoidForm } from "@/components/VoidForm";
import { Notice } from "@/components/Notice";
import { SignaturePad } from "@/components/SignaturePad";
import { SubmitButton } from "@/components/SubmitButton";
import { TicketStepper } from "@/components/TicketStepper";
import { CAN_PAY, CAN_WRITE_TICKETS, SENIOR, requireUser } from "@/lib/auth";
import { ticketJourney } from "@/lib/ticket-journey";
import {
  cashPaid, draftSnapshot, earlierKyc, getBrand, holdActive, holdMatch, getCustody, getEvents, getItems, getKyc, getPayments, getTicket, holdNames,
  listDevices, otherTicketsForPhone, snapshotById, type Item,
} from "@/lib/data";
import { getDisputes, invoicesFor, lotOfTicket } from "@/lib/books-data";
import { query } from "@/lib/db";
import { inr, inr2, when } from "@/lib/format";
import { averagePurity, changePercent, stageTotals } from "@/lib/melt";
import { configForFine, fineGrams, hasSlabs, quoteItem, slabIndex, slabLabel, type ItemQuote, type RateConfig } from "@/lib/pricing";
import { saveBill } from "@/app/compliance";
import { saveCctv, saveSource, overrideHold, reviewVelocity, markLeft } from "@/app/police";
import { PhotoInput } from "@/components/PhotoInput";
import { GOLD_SOURCES, MELT_WAIT_MESSAGE, custodyWait, hasFuzzyMatch, needsCustodyHold } from "@/lib/compliance-rules";
import { getCompliance } from "@/lib/data";
import { FLAGS, OWNERSHIP_DECLARATION, extraTestProblem, fineDropPercent, kycMissing, phoneKey, sameName, scaleUsable, signBlockers, todayIST, xrfUsable, type Flag } from "@/lib/rules";
import { linkedVisits, selfKeys, velocityForTicket } from "@/lib/watch";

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
  const [items, snap, brand, events, samePhone, kyc, payments, held, devices, custody] = await Promise.all([
    getItems(ticket.id),
    // A draft follows today's rates. Everything later uses the rates the customer agreed to.
    status === "draft" ? draftSnapshot(ticket) : ticket.snapshot_id ? snapshotById(ticket.snapshot_id) : null,
    getBrand(),
    getEvents(ticket.id),
    otherTicketsForPhone(ticket),
    getKyc(ticket.id),
    status === "signed" ? getPayments(ticket.id) : [],
    holdNames(),
    listDevices(ticket.store_id),
    ticket.estimate_at !== null ? getCustody(ticket.id) : [],
  ]);
  const [disputes, exchanges, inLot] = await Promise.all([
    melted ? getDisputes(ticket.id) : [],
    status === "signed" ? invoicesFor({ ticketId: ticket.id }) : [],
    status === "signed" && senior ? lotOfTicket(ticket.id) : null,
  ]);
  const disputeOpen = disputes.some((d) => d.resolution === null);
  const h = await headers();
  const origin = process.env.APP_URL?.replace(/\/$/, "") || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const today = todayIST();
  const activeScales = devices.filter((d) => d.kind === "scale" && d.active);
  const usableScales = activeScales.filter((d) => scaleUsable(d, today));
  const usableXrfs = devices.filter((d) => d.kind === "xrf" && xrfUsable(d));
  // Once any scale is registered, weighing needs one whose certificate is in date.
  const scaleLapsed = activeScales.length > 0 && usableScales.length === 0;
  const earlier = !kyc && (status === "draft" || status === "melting" || status === "signed") ? await earlierKyc(ticket) : null;
  const kycDone = kycMissing(kyc).length === 0;
  const cash = status === "signed" ? await cashPaid(query, ticket.phone, kyc?.id_number ?? null) : { today: 0, total: 0 };
  const nameOnHold = held.some((n) => sameName(n, ticket.customer_name) || (kyc !== null && sameName(n, kyc.legal_name)));
  const live = (list: Item[], config: RateConfig | undefined): (ItemQuote | null)[] =>
    list.map((it) => (config ? quoteItem(config, { netWeight: it.net_weight, purity: it.purity }) : null));
  const sum = (qs: (ItemQuote | null)[]) => qs.reduce((s, q) => s + (q?.payout ?? 0), 0);

  const quoteItems = items.filter((it) => it.stage === "quote");
  const meltItems = items.filter((it) => it.stage === "melt");
  // The bracket comes from the pure gold weighed at the counter, and stays the same after melting.
  const visitFine = fineGrams(quoteItems.map((it) => ({ netWeight: it.net_weight, purity: it.purity })));
  const rates = snap ? configForFine(snap.config, visitFine) : undefined;
  const slabAt = snap && hasSlabs(snap.config) && quoteItems.length > 0 ? slabIndex(snap.config, visitFine) : -1;
  const slab = slabAt >= 0 ? snap!.config.slabs![slabAt] : null;
  const nextSlab = slabAt >= 0 ? snap!.config.slabs![slabAt + 1] ?? null : null;
  const quoteQuotes = status === "draft" ? live(quoteItems, rates) : quoteItems.map((it) => it.calc);
  const meltQuotes = status === "melting" ? live(meltItems, rates) : meltItems.map((it) => it.calc);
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
  const policy = await getCompliance();
  const person = selfKeys(ticket, kyc);
  const velocity = await velocityForTicket(query, ticket.id, person, quoteItems.map((it) => ({ gross: it.gross_weight })), policy, brand.cashLimit);
  const linked = await linkedVisits(query, person, ticket.id, policy);
  const earlierPhotos = senior ? linked.tickets.filter((t) => t.photo) : [];
  const policeHold = await holdMatch({ phone: ticket.phone, idNumber: kyc?.id_number, name: kyc?.legal_name || ticket.customer_name, address: kyc?.address || ticket.address || undefined });
  const flagged = needsCustodyHold({
    staffFlags: ticket.flags, velocity: velocity.needsReview,
    fuzzy: linked.tickets.some((t) => hasFuzzyMatch(t.why.split(", "))), policeHold: policeHold !== null,
  });
  const meltDay = ticket.melt_hold_until ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ticket.melt_hold_until)) : null;
  const meltWait = custodyWait({
    today, until: meltDay, holdAll: policy.holdAll, flagged, overridden: ticket.hold_override_by != null, alreadyMelted: meltItems.length > 0,
  });
  const blockers = signBlockers({
    kyc, total: finalTotal, panGate: brand.panGate, form97OnFile: !!kyc?.form97_file,
    flags: ticket.flags, flagsReviewed: ticket.flags_reviewed_by !== null,
    goldSource: ticket.gold_source, sourceRequired: true,
    velocityReview: velocity.needsReview && ticket.velocity_reviewed_by === null,
    melt: status === "melting" ? { dropPercent: drop, threshold: brand.varianceLimit, approved: ticket.variance_approved_by !== null } : undefined,
  });
  if (disputeOpen) blockers.push("A dispute is open. The owner or a manager must close it first.");
  const testProblem = status === "draft"
    ? extraTestProblem(quoteItems.map((it, i) => ({ ...it, payout: quoteQuotes[i]?.payout ?? 0 })), brand.extraTestValue) : null;
  if (testProblem) blockers.push(testProblem);
  const visitPending = status === "draft" && ticket.visit_type === "doorstep" && !ticket.visit_started_at;
  const holdRunning = status === "draft" && holdActive(ticket);
  const holdOver = status === "draft" && ticket.hold_until !== null && !holdRunning;
  const meltFee = status === "draft" ? brand.meltFee : ticket.melt_fee ?? 0;
  const receipt = ticket.verify_code
    ? `${brand.brandName}: we bought your gold on ticket ${ticket.number} for ${inr(ticket.total ?? 0)}. Check this record any time: ${origin}/v/${ticket.verify_code}${brand.phone ? ` . Questions or complaints: ${brand.phone}` : ""}`
    : "";
  const blockerNote = (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      <p className="font-semibold">The customer cannot sign yet:</p>
      <ul className="ml-5 list-disc">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
    </div>
  );
  const statusText = status === "signed" ? (ticket.paid >= (ticket.total ?? 0) ? "signed and paid" : "signed, payment due") : STATUS_TEXT[status];

  const custodyLocked = ticket.paid > 0;
  const journey = ticketJourney({
    status,
    kycDone,
    itemCount: quoteItems.length,
    estimateAccepted: melted,
    meltCount: meltItems.length,
    paid: ticket.paid,
    total: ticket.total,
    ticketId: ticket.id,
  });
  return (
    <div className="min-w-0 max-w-full overflow-x-clip">
      <Notice error={error} />
      <TicketStepper journey={journey} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{ticket.number} <span className="text-base font-medium text-stone-500">({statusText})</span></h1>
          <p className="text-sm text-stone-600">
            {ticket.customer_name} · {ticket.phone} · {ticket.visit_type === "doorstep" ? `Doorstep: ${ticket.address}` : "At the shop"} · {when(ticket.created_at)}{ticket.voucher_no ? ` · Voucher ${ticket.voucher_no}` : ""}
          </p>
        </div>
        {status === "signed" && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
            <a className="btn col-span-2" href={`/app/tickets/${ticket.id}/slip`} target="_blank">Open voucher (PDF)</a>
            {ticket.verify_code && (
              <a
                className="btn-ghost" target="_blank" rel="noreferrer"
                href={`https://wa.me/91${phoneKey(ticket.phone)}?text=${encodeURIComponent(receipt)}`}
              >
                Receipt on WhatsApp
              </a>
            )}
            {ticket.verify_code && (
              <a className="btn-ghost" href={`sms:+91${phoneKey(ticket.phone)}?body=${encodeURIComponent(receipt)}`}>Receipt by SMS</a>
            )}
          </div>
        )}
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

      {ticket.visit_type === "doorstep" && (visitPending ? canWrite : ticket.visit_started_at !== null) && (
        <section className="card mb-4" id="visit">
          <h2 className="mb-2 font-semibold">Doorstep visit</h2>
          {visitPending ? <VisitForm ticketId={ticket.id} address={ticket.address} /> : (
            <p className="text-sm">
              Started {when(ticket.visit_started_at!)}.{" "}
              {ticket.visit_lat !== null && ticket.visit_lng !== null ? (
                <>
                  Location {ticket.visit_lat.toFixed(5)}, {ticket.visit_lng.toFixed(5)}{ticket.visit_accuracy ? `, within ${ticket.visit_accuracy} m` : ""}.{" "}
                  <a className="text-amber-800 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${ticket.visit_lat},${ticket.visit_lng}`}>Open in Maps</a>
                </>
              ) : <span className="font-semibold text-red-700">No location recorded: {ticket.visit_no_location}.</span>}
              {senior && ticket.visit_selfie && <> · <a className="text-amber-800 underline" target="_blank" href={`/app/files/${ticket.visit_selfie}`}>Photo with the customer</a></>}
            </p>
          )}
        </section>
      )}

      {status !== "void" && status !== "declined" || kyc ? (
        <KycCard ticket={ticket} kyc={kyc} earlier={earlier} canWrite={canWrite} senior={senior} />
      ) : null}

      {(status === "draft" && canWrite) || ticket.flags.length > 0 ? (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Red-flag check</h2>
          {ticket.flags.length > 0 && (senior ? (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
              <p className="font-semibold">Recorded: {ticket.flags.map((f) => FLAGS[f as Flag] ?? f).join(", ")}</p>
              {ticket.flag_note && <p>{ticket.flag_note}</p>}
              <p className="mt-1">{ticket.flags_reviewed_by ? `Reviewed and allowed: ${ticket.flags_review_note}` : "Waiting for the owner or a manager to review."}</p>
            </div>
          ) : (
            <p className="mb-3 text-sm">{ticket.flags_reviewed_by ? "A manager has reviewed this ticket." : "A manager needs to review this ticket before it can continue."}</p>
          ))}
          {(status === "draft" || status === "melting") && canWrite && (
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
          {(status === "draft" || status === "melting") && senior && ticket.flags.length > 0 && !ticket.flags_reviewed_by && (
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

      <section className="card mb-4" id="items">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">{melted ? "Estimate before melting" : "Quote"}</h2>
          {snap ? (
            <p className="text-sm text-stone-600">24K rate {inr2(snap.config.marketRate)}/g · rates published {when(snap.created_at)}</p>
          ) : status === "draft" ? (
            <p className="text-sm text-red-700">No rates published yet.</p>
          ) : null}
        </div>
        <ItemsBlock
            readingSpread={brand.readingSpread}
          items={quoteItems} quotes={quoteQuotes}
          total={quoteItems.length > 0 && snap ? quoteTotal : null}
          totalLabel={melted ? "Estimate accepted by the customer" : "Total payout to customer"}
          removableOn={status === "draft" && canWrite ? ticket.id : undefined}
          empty="No items yet."
        />
        {slab && (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm" id="bracket">
            <span className="font-semibold">Bracket: {slabLabel(snap!.config, slabAt).toLowerCase()} of pure gold.</span>{" "}
            This visit has {visitFine.toFixed(3)} g of pure gold, so we pay {100 - slab.keep}% of the gold value.
            {status === "draft" && nextSlab && <> {(nextSlab.from - visitFine).toFixed(3)} g more pure gold reaches the next bracket, which pays {100 - nextSlab.keep}%.</>}
            {melted && <> The bracket was fixed when the estimate was accepted.</>}
          </p>
        )}
        {holdRunning && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p>These rates are held for the customer until <span className="font-semibold">{when(ticket.hold_until!)}</span>. After that the ticket goes back to the rates of the day.</p>
            {senior && (
              <form action={releaseHold}><input type="hidden" name="ticket_id" value={ticket.id} /><SubmitButton className="btn-ghost" pendingText="Saving…">End the hold now</SubmitButton></form>
            )}
          </div>
        )}
        {holdOver && <p className="mt-3 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm">The rate hold ended {when(ticket.hold_until!)}. This quote is on the rates published now.</p>}
        {status === "draft" && canWrite && brand.holdHours > 0 && ticket.hold_until === null && quoteItems.length > 0 && snap && (
          <form action={holdRate} className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-200 pt-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <p className="text-sm text-stone-600">Customer wants to think it over? Keep these rates for {brand.holdHours} hours. Nothing is melted or bought until they come back and sign.</p>
            <SubmitButton className="btn-ghost" pendingText="Saving…">Hold these rates for {brand.holdHours} hours</SubmitButton>
          </form>
        )}
        {melted && ticket.estimate_at && (
          <p className="mt-2 text-sm text-stone-600">Estimate accepted and melting agreed {when(ticket.estimate_at)}. These figures can no longer be changed.</p>
        )}
      </section>

      {melted && (
        <CustodyCard
          ticketId={ticket.id} events={custody} locked={custodyLocked} isOwner={user.role === "owner"}
          canAdd={(!custodyLocked && canWrite && status !== "void") || (custodyLocked && user.role === "owner")}
        />
      )}

      {melted && (
        <DisputeCard
          ticketId={ticket.id} disputes={disputes} senior={senior} isOwner={user.role === "owner"} today={today} phone={brand.phone}
          canOpen={senior && ((status === "melting" && meltItems.length > 0) || (status === "signed" && ticket.paid < (ticket.total ?? 0)))}
          canRenegotiate={status === "melting"}
        />
      )}

      {melted && (
        <section className="card mb-4" id="melt">
          <h2 className="mb-3 font-semibold">After melting</h2>
          <ItemsBlock
            readingSpread={brand.readingSpread}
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
                  <tr><th className="th" /><th className="th num max-sm:px-1.5">Estimate</th><th className="th num max-sm:px-1.5">After melt</th><th className="th num max-sm:px-1.5">Change</th></tr>
                </thead>
                <tbody>
                  <tr className="border-b border-stone-100">
                    <th scope="row" className="td max-sm:px-1.5 text-left font-normal">Weight</th>
                    <td className="td num whitespace-nowrap max-sm:px-1.5">{est.weight.toFixed(2)} g</td><td className="td num whitespace-nowrap max-sm:px-1.5">{fin.weight.toFixed(2)} g</td>
                    <td className="td num whitespace-nowrap max-sm:px-1.5">{signed(changePercent(est.weight, fin.weight), 2, "%")}</td>
                  </tr>
                  <tr className="border-b border-stone-100">
                    <th scope="row" className="td max-sm:px-1.5 text-left font-normal">Purity</th>
                    <td className="td num whitespace-nowrap max-sm:px-1.5">{averagePurity(est).toFixed(2)}%</td><td className="td num whitespace-nowrap max-sm:px-1.5">{averagePurity(fin).toFixed(2)}%</td>
                    <td className="td num whitespace-nowrap max-sm:px-1.5">{signed(averagePurity(fin) - averagePurity(est), 2, " points")}</td>
                  </tr>
                  <tr className="border-b border-stone-100">
                    <th scope="row" className="td max-sm:px-1.5 text-left font-normal">Pure gold</th>
                    <td className="td num whitespace-nowrap max-sm:px-1.5">{est.fine.toFixed(3)} g</td><td className="td num whitespace-nowrap max-sm:px-1.5">{fin.fine.toFixed(3)} g</td>
                    <td className="td num whitespace-nowrap max-sm:px-1.5">{signed(changePercent(est.fine, fin.fine), 2, "%")}</td>
                  </tr>
                  <tr>
                    <th scope="row" className="td max-sm:px-1.5 text-left font-semibold">Payout</th>
                    <td className="td num whitespace-nowrap max-sm:px-1.5">{inr(est.payout)}</td><td className="td num whitespace-nowrap max-sm:px-1.5 font-bold">{inr(fin.payout)}</td>
                    <td className="td num whitespace-nowrap max-sm:px-1.5 font-semibold">{fin.payout >= est.payout ? "+" : "−"}{inr(Math.abs(fin.payout - est.payout))}</td>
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
          {scaleLapsed ? (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              No scale with a verification certificate in date is registered, so nothing can be weighed. {user.role === "owner" ? "Renew or add a scale in Settings." : "Tell the owner."}
            </p>
          ) : visitPending ? (
            <p className="text-sm text-stone-600">Start the doorstep visit above first.</p>
          ) : status === "melting" && !custody.some((c) => c.type === "sealed") ? (
            <p className="text-sm text-stone-600">Record the sealed bag number under Custody above first.</p>
          ) : (
            <ItemForm key={items.length} ticketId={ticket.id} melt={status === "melting"} scales={usableScales} xrfs={usableXrfs} extraTestValue={brand.extraTestValue} />
          )}
        </section>
      )}

      {ticket.seized_at && <p className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900">Seized. This gold is out of stock and out of lots.</p>}
      {ticket.legal_hold && !ticket.seized_at && <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">Under a police enquiry. Do not melt, lot, or destroy the record.</p>}
      {(status === "draft" || status === "melting") && canWrite && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Where the gold came from</h2>
          <form action={saveSource} className="grid gap-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <label className="text-sm">Source
              <select className="input" name="gold_source" defaultValue={ticket.gold_source ?? ""}>
                <option value="">Choose</option>
                {Object.entries(GOLD_SOURCES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            <label className="text-sm">Note, if other<input className="input" name="gold_source_note" defaultValue={ticket.gold_source_note ?? ""} /></label>
            <SubmitButton className="btn-ghost" pendingText="Saving…">Save source</SubmitButton>
          </form>
          <form action={saveCctv} className="mt-3 grid gap-2 sm:grid-cols-2">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <input className="input" name="cctv_camera" placeholder="Camera or counter" defaultValue={ticket.cctv_camera ?? ""} />
            <input className="input" name="cctv_nvr" placeholder="NVR name" defaultValue={ticket.cctv_nvr ?? ""} />
            <input className="input" name="cctv_clip" placeholder="Clip or file reference" defaultValue={ticket.cctv_clip ?? ""} />
            <SubmitButton className="btn-ghost" pendingText="Saving…">Save CCTV</SubmitButton>
          </form>
          {ticket.cctv_at && <p className="mt-1 text-xs text-stone-500">CCTV time {when(ticket.cctv_at)}{ticket.cctv_nvr ? ` · ${ticket.cctv_nvr}` : ""}{ticket.cctv_clip ? ` · ${ticket.cctv_clip}` : ""}.</p>}
          <form action={saveBill} className="mt-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <PhotoInput name="bill" label="Photo of a purchase bill, if they have one" camera="environment" onFile={ticket.bill_file !== null} />
            <SubmitButton className="btn-ghost mt-2" pendingText="Saving…">Save the bill photo</SubmitButton>
          </form>
        </section>
      )}
      {earlierPhotos.length > 0 && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Compare with an earlier photo</h2>
          <ul className="space-y-1 text-sm">
            {earlierPhotos.map((p) => (
              <li key={p.id}><a className="text-amber-800 underline" href={`/app/files/${p.photo}`}>{p.number}</a> · matched on {p.why}</li>
            ))}
          </ul>
        </section>
      )}
      {senior && velocity.needsReview && (status === "draft" || status === "melting") && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Manager review</h2>
          <ul className="mb-2 list-disc pl-5 text-sm">{velocity.flags.map((f) => <li key={f.code}>{f.text}</li>)}</ul>
          <p className="mb-2 text-sm text-stone-600">Cash payout is blocked. Pay by bank, or decline. Write what you checked before the customer signs. Do not tell the seller.</p>
          {ticket.velocity_reviewed_by === null && (
            <form action={reviewVelocity} className="flex gap-2">
              <input type="hidden" name="ticket_id" value={ticket.id} />
              <input className="input" name="velocity_review_note" placeholder="What you checked" required minLength={5} />
              <SubmitButton className="btn" pendingText="Saving…">Review</SubmitButton>
            </form>
          )}
        </section>
      )}
      {meltWait.blockMelt && <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">{MELT_WAIT_MESSAGE}</p>}
      {user.role === "owner" && (meltWait.blockMelt || meltWait.blockLot) && (
        <form action={overrideHold} className="card mb-4 flex gap-2">
          <input type="hidden" name="ticket_id" value={ticket.id} />
          <input className="input" name="reason" placeholder="Reason for releasing the wait" required minLength={5} />
          <SubmitButton className="btn-ghost" pendingText="Saving…">Release the wait</SubmitButton>
        </form>
      )}
      {(status === "draft" || status === "melting") && canWrite && (
        <form action={markLeft} className="mb-4 flex gap-2">
          <input type="hidden" name="ticket_id" value={ticket.id} />
          <input className="input" name="reason" placeholder="Seller left: reason" />
          <SubmitButton className="btn-ghost" pendingText="Saving…">Record that they left</SubmitButton>
        </form>
      )}
      {canWrite && status === "draft" && quoteItems.length > 0 && snap && (
        <section className="card mb-4" id="consent">
          <h2 className="mb-1 font-semibold">Customer acceptance</h2>
          <p className="mb-3 text-sm text-stone-600">
            Turn the screen to the customer. Buy the items as they are for {inr(quoteTotal)}, or take {inr(quoteTotal)} as an estimate and melt them to fix the final payout.
          </p>
          {blockers.length > 0 ? blockerNote : (
          <form className="space-y-3">
            <input type="hidden" name="ticket_id" value={ticket.id} />
            <input type="hidden" name="snapshot_id" value={snap.id} />
            <input type="hidden" name="total" value={quoteTotal} />
            <input type="hidden" name="melt_fee" value={brand.meltFee} />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="declaration" required className="mt-1 size-4" />
              <span>
                {OWNERSHIP_DECLARATION} I accept the weights, purity and amount shown above.
                If the items are melted, I understand that melting cannot be undone and that the final payout will be based on the weight and purity after melting, which may be lower than this estimate.
                {brand.meltFee > 0 && <> If I refuse the final payout after melting, I will take back the melted gold and pay a melting charge of {inr(brand.meltFee)}.</>}
              </span>
            </label>
            <SignaturePad />
            <div className="grid gap-3 sm:grid-cols-2" id="sign-choice">
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                <p className="font-semibold">Melt first</p>
                <p className="mb-3 text-sm text-stone-700">{policy.holdAll || flagged ? MELT_WAIT_MESSAGE : "The amount above is an estimate. The bag is sealed now and melted today, in front of the customer. The customer is paid on the melt result and signs again."}</p>
                <SubmitButton formAction={acceptEstimate} className="btn w-full" pendingText="Saving…">Accept as estimate and agree to melting</SubmitButton>
              </div>
              <div className="rounded-xl border border-stone-200 p-3">
                <p className="font-semibold">Buy as it is, no melting</p>
                <p className="mb-3 text-sm text-stone-700">The amount above is final. The ticket goes straight to payout and no melt details are entered.</p>
                <SubmitButton formAction={signTicket} className="btn-ghost w-full" pendingText="Saving…">Accept quote and sign (no melting)</SubmitButton>
              </div>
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
        <section className="card mb-4" id="sign">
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
          {meltItems.length === 0 ? (
            <form action={declineTicket} className="mt-4 border-t border-stone-200 pt-3">
              <input type="hidden" name="ticket_id" value={ticket.id} />
              <p className="mb-2 text-sm text-stone-600">If the customer changes their mind before melting, the items go back to them and the ticket is closed.</p>
              <SubmitButton className="btn-ghost" pendingText="Saving…">Customer withdrew before melting</SubmitButton>
            </form>
          ) : (
            <details className="mt-4 border-t border-stone-200 pt-3" id="refuse">
              <summary className="cursor-pointer text-sm font-semibold text-stone-700">Customer refused the final payout</summary>
              <form action={declineTicket} className="mt-3 space-y-3">
                <input type="hidden" name="ticket_id" value={ticket.id} />
                <p className="text-sm text-stone-600">
                  The melted gold, {fin.weight.toFixed(3)} g, goes back to the customer and the ticket is closed. The customer signs below for what they received.
                </p>
                <div><label className="label" htmlFor="refuse_reason">Why the customer refused</label><input className="input" id="refuse_reason" name="reason" required minLength={5} maxLength={300} /></div>
                {meltFee > 0 && (
                  <fieldset className="rounded-lg border border-stone-200 p-3 text-sm">
                    <legend className="px-1 font-medium">Melting charge of {inr(meltFee)}, agreed when the estimate was signed</legend>
                    <label className="mr-4 inline-flex items-center gap-2"><input type="radio" name="fee_action" value="collected" required /> Collected</label>
                    <label className="inline-flex items-center gap-2"><input type="radio" name="fee_action" value="waived" required /> Waived (owner or manager only)</label>
                    <div className="mt-2 max-w-48">
                      <label className="label" htmlFor="fee_mode">Paid by</label>
                      <select className="input" id="fee_mode" name="fee_mode"><option value="cash">Cash</option><option value="upi">UPI</option></select>
                    </div>
                  </fieldset>
                )}
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="declaration" required className="mt-1 size-4" />
                  <span>I have received my melted gold, {fin.weight.toFixed(3)} g, back from {brand.brandName}, and no money was paid to me{meltFee > 0 ? `. Any melting charge I paid is recorded above` : ""}.</span>
                </label>
                <SignaturePad />
                <SubmitButton className="btn-ghost" pendingText="Saving…">Hand the gold back and close the ticket</SubmitButton>
              </form>
            </details>
          )}
        </section>
      )}

      {(ticket.estimate_signature || ticket.signature) && (
        <section className="card mb-4">
          <h2 className="mb-2 font-semibold">Signatures</h2>
          <div className="flex flex-wrap gap-6">
            {ticket.estimate_signature && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ticket.estimate_signature} alt="Customer signature on the estimate" className="h-auto max-w-full rounded border border-stone-200" />
                <figcaption className="mt-1 text-xs text-stone-600">Estimate and melting agreed {ticket.estimate_at ? when(ticket.estimate_at) : ""}</figcaption>
              </figure>
            )}
            {ticket.signature && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={ticket.signature} alt="Customer signature on the final payout" className="h-auto max-w-full rounded border border-stone-200" />
                <figcaption className="mt-1 text-xs text-stone-600">{melted ? "Final payout" : "Quote"} accepted {ticket.signed_at ? when(ticket.signed_at) : ""}</figcaption>
              </figure>
            )}
          </div>
        </section>
      )}

      {status === "signed" && (
        <ExchangeCard
          ticketId={ticket.id} invoices={exchanges} owed={(ticket.total ?? 0) - ticket.paid} canIssue={senior} isOwner={user.role === "owner"} gstRate={brand.gstRate}
          ready={!kycDone ? "Complete the customer's KYC before issuing an exchange invoice."
            : disputeOpen ? "Close the dispute before issuing an exchange invoice."
            : !brand.gstin || !brand.gstConfirmed ? "To set old gold against new jewellery, the owner adds the GSTIN and switches on GST invoices in Settings."
            : null}
        />
      )}

      {inLot && (
        <section className="card mb-4 text-sm" id="lot">
          <h2 className="mb-1 font-semibold">Where the gold went</h2>
          <p>
            In <Link className="font-semibold text-amber-800 underline" href={`/app/lots/${inLot.lot.id}`}>{inLot.lot.number}</Link>
            {inLot.lot.status === "open" ? ", not sent yet." : ` to ${inLot.lot.dispatch_to}, sent ${inLot.lot.dispatch_date}${inLot.lot.status === "settled" ? `, paid ${inLot.lot.payment_date}.` : ", payment awaited."}`}
          </p>
          {user.role === "owner" && inLot.pnl && (
            <p className="mt-1">
              Owner only: sold for {inr2(inLot.pnl.proceeds)}, less payout {inr(inLot.pnl.payout)} and costs {inr2(inLot.pnl.costs)}:{" "}
              <span className="font-semibold">realised {inLot.pnl.pnl >= 0 ? "profit" : "loss"} {inr2(Math.abs(inLot.pnl.pnl))}</span>
            </p>
          )}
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
    </div>
  );
}
