import { addCustody } from "@/app/compliance";
import type { Custody } from "@/lib/data";
import { when } from "@/lib/format";
import { CUSTODY } from "@/lib/rules";
import { SubmitButton } from "./SubmitButton";

/** The trail of who held the gold once the customer agreed to melting. */
export function CustodyCard({ ticketId, events, canAdd, locked = false, isOwner = false }: {
  ticketId: number; events: Custody[]; canAdd: boolean; locked?: boolean; isOwner?: boolean;
}) {
  const sealed = events.some((e) => e.type === "sealed");
  return (
    <section className="card mb-4" id="custody">
      <h2 className="mb-2 font-semibold">Custody of the gold</h2>
      {events.length === 0 ? (
        <p className="mb-3 text-sm text-stone-600">Seal the items in a tamper-evident bag in front of the customer and record the bag number. A melt result cannot be entered before that.</p>
      ) : (
        <ol className="mb-3 space-y-1 text-sm">
          {events.map((e) => (
            <li key={e.id}>
              <span className="text-stone-500">{when(e.created_at)} · {e.user_name ?? "System"}:</span>{" "}
              <span className="font-medium">{CUSTODY[e.type]}</span>{e.bag_id ? `, bag ${e.bag_id}` : ""}{e.note ? `. ${e.note}` : ""}
            </li>
          ))}
        </ol>
      )}
      {locked && <p className="mb-3 text-sm text-stone-600">This ticket has been paid, so the trail is locked. {isOwner ? "You can add a note. It is kept in the audit log and cannot be edited." : "Only the owner can add a note."}</p>}
      {canAdd && (
        <form action={addCustody} className="grid gap-3 sm:grid-cols-3">
          <input type="hidden" name="ticket_id" value={ticketId} />
          <div>
            <label className="label" htmlFor="custody_type">What happened</label>
            <select className="input" id="custody_type" name="type" defaultValue={locked ? "note" : sealed ? "to_melter" : "sealed"}>
              {(locked ? [["note", CUSTODY.note]] as const : Object.entries(CUSTODY).filter(([k]) => k !== "note")).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="bag_id">Bag number (when sealing)</label>
            <input className="input uppercase" id="bag_id" name="bag_id" maxLength={40} autoComplete="off" />
          </div>
          <div>
            <label className="label" htmlFor="custody_note">Who has it now, or where it is</label>
            <input className="input" id="custody_note" name="note" maxLength={200} />
          </div>
          <div className="sm:col-span-3"><SubmitButton className="btn-ghost" pendingText="Saving…">Add to the custody trail</SubmitButton></div>
        </form>
      )}
    </section>
  );
}
