import { openDispute, resolveDispute, saveReassay } from "@/app/books";
import { COST_BEARERS, DISPUTE_TYPES, RESOLUTIONS } from "@/lib/books";
import type { Dispute } from "@/lib/books-data";
import { when } from "@/lib/format";
import { SubmitButton } from "./SubmitButton";

/** Disputes about a melt result: what the customer objected to, the sample kept, any re-assay, and how it ended. */
export function DisputeCard({ ticketId, disputes, canOpen, senior, isOwner, canRenegotiate, today, phone }: {
  ticketId: number; disputes: Dispute[]; canOpen: boolean; senior: boolean; isOwner: boolean; canRenegotiate: boolean; today: string; phone: string;
}) {
  const open = disputes.find((d) => d.resolution === null);
  if (disputes.length === 0 && !canOpen) return null;
  return (
    <section className="card mb-4" id="dispute">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Disputes</h2>
        {open && <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900">Open: payout on hold</span>}
      </div>
      {disputes.map((d) => (
        <div key={d.id} className="mb-3 rounded-lg border border-stone-200 p-3 text-sm">
          <p className="font-medium">{DISPUTE_TYPES[d.type]}</p>
          <p>{d.reason}</p>
          <p className="text-stone-600">
            Opened {when(d.opened_at)} by {d.opened_by_name}
            {d.sample_id ? ` · sealed sample ${d.sample_id}${d.sample_until ? `, kept until ${d.sample_until}` : ""}` : ""}
          </p>
          {d.reassay_centre && (
            <p className="text-stone-600">
              Re-assay at {d.reassay_centre}, asked for on {d.reassay_requested_on}, paid by {d.cost_bearer ? COST_BEARERS[d.cost_bearer].toLowerCase() : "?"}
              {d.reassay_purity !== null ? `. Result ${d.reassay_purity.toFixed(2)}%` : ". Result awaited"}
            </p>
          )}
          {d.resolution && (
            <p className="mt-1">
              <span className="font-medium">{RESOLUTIONS[d.resolution]}</span> · {d.resolved_at ? when(d.resolved_at) : ""} by {d.resolved_by_name}
              {d.resolution_note && d.resolution_note !== d.reason ? `: ${d.resolution_note}` : ""}
            </p>
          )}
          {d.fee_charged > 0 && <p>Melting charge of Rs {d.fee_charged.toLocaleString("en-IN")} taken by {d.fee_mode === "upi" ? "UPI" : "cash"}.</p>}
          {d.return_signature && (
            <figure className="mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={d.return_signature} alt="Customer signature for the gold handed back" className="h-auto max-w-full rounded border border-stone-200" />
              <figcaption className="mt-1 text-xs text-stone-600">Customer signed for the melted gold handed back</figcaption>
            </figure>
          )}
        </div>
      ))}
      {open && senior && (
        <div className="grid gap-4 sm:grid-cols-2">
          <form action={saveReassay} className="space-y-3 rounded-lg border border-stone-200 p-3">
            <input type="hidden" name="ticket_id" value={ticketId} />
            <h3 className="font-semibold">Re-assay at a centre the customer chose</h3>
            <div><label className="label" htmlFor="reassay_centre">Assay centre</label><input className="input" id="reassay_centre" name="reassay_centre" required minLength={3} maxLength={100} defaultValue={open.reassay_centre ?? ""} /></div>
            <div><label className="label" htmlFor="reassay_requested_on">Asked for on</label><input className="input" id="reassay_requested_on" name="reassay_requested_on" type="date" required max={today} defaultValue={open.reassay_requested_on ?? today} /></div>
            <div>
              <label className="label" htmlFor="cost_bearer">Who pays for it</label>
              <select className="input" id="cost_bearer" name="cost_bearer" defaultValue={open.cost_bearer ?? "customer"}>
                {Object.entries(COST_BEARERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div><label className="label" htmlFor="reassay_purity">Result, purity % (leave blank until it is back)</label><input className="input" id="reassay_purity" name="reassay_purity" type="number" step="0.01" min="0.01" max="100" inputMode="decimal" defaultValue={open.reassay_purity ?? ""} /></div>
            <SubmitButton className="btn-ghost" pendingText="Saving…">Save re-assay</SubmitButton>
          </form>
          <form action={resolveDispute} className="space-y-3 rounded-lg border border-stone-200 p-3">
            <input type="hidden" name="ticket_id" value={ticketId} />
            <h3 className="font-semibold">Close the dispute</h3>
            <div>
              <label className="label" htmlFor="resolution">Outcome</label>
              <select className="input" id="resolution" name="resolution" defaultValue="upheld">
                <option value="upheld">{RESOLUTIONS.upheld}</option>
                {isOwner && canRenegotiate && <option value="renegotiated">{RESOLUTIONS.renegotiated} (owner)</option>}
              </select>
            </div>
            <div><label className="label" htmlFor="resolution_note">What was decided and why</label><textarea className="input" id="resolution_note" name="resolution_note" required minLength={5} maxLength={300} rows={3} /></div>
            <p className="text-xs text-stone-500">
              If new figures are agreed, remove the melt result afterwards and enter the agreed weight and purity.
              If the customer takes the gold back instead, use &quot;Customer refused the final payout&quot; below, which takes their signature for it.
            </p>
            <SubmitButton pendingText="Saving…">Close dispute</SubmitButton>
          </form>
        </div>
      )}
      {!open && canOpen && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-amber-800">The customer disputes the melt result</summary>
          <form action={openDispute} className="mt-3 grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="ticket_id" value={ticketId} />
            <div className="sm:col-span-2"><label className="label" htmlFor="dispute_reason">What the customer disputes</label><textarea className="input" id="dispute_reason" name="reason" required minLength={5} maxLength={300} rows={2} /></div>
            <div><label className="label" htmlFor="sample_id">Sealed sample number</label><input className="input uppercase" id="sample_id" name="sample_id" required minLength={3} maxLength={40} /></div>
            <div><label className="label" htmlFor="sample_until">Sample kept until</label><input className="input" id="sample_until" name="sample_until" type="date" required min={today} /></div>
            <p className="text-xs text-stone-500 sm:col-span-2">Opening a dispute puts the signature and the payout on hold until the owner or a manager closes it. Tell the customer they can call {phone || "the shop"} about it.</p>
            <div className="sm:col-span-2"><SubmitButton className="btn-ghost" pendingText="Saving…">Open dispute</SubmitButton></div>
          </form>
        </details>
      )}
    </section>
  );
}
