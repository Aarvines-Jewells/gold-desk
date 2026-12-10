"use client";

import { useState } from "react";
import { voidTicket } from "@/app/actions";
import { SubmitButton } from "./SubmitButton";

/** Voiding takes two steps: a reason, then a confirmation that names the ticket. */
export function VoidForm({ ticketId, number }: { ticketId: number; number: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <form
      action={voidTicket} className="mt-3 max-w-lg space-y-3"
      onSubmit={(e) => {
        // The first press only asks. Nothing is sent until the confirmation button is pressed.
        if (!asking) { e.preventDefault(); setAsking(true); }
      }}
    >
      <input type="hidden" name="ticket_id" value={ticketId} />
      <input type="hidden" name="confirm_number" value={asking ? number : ""} />
      <div>
        <label className="label" htmlFor="reason">Reason</label>
        <input className="input" id="reason" name="reason" required minLength={3} maxLength={200} readOnly={asking} placeholder="Test entry, duplicate, entered by mistake" />
      </div>
      {asking ? (
        <div role="alertdialog" aria-label={`Void ticket ${number}`} className="rounded-lg border border-red-200 bg-red-50 p-3">
          <p className="mb-2 text-sm font-semibold text-red-900">Void ticket {number}? This cannot be undone.</p>
          <div className="flex flex-wrap gap-2">
            <SubmitButton className="btn bg-red-700 hover:bg-red-800" pendingText="Voiding…">Yes, void {number}</SubmitButton>
            <button type="button" className="btn-ghost" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btn-ghost">Void ticket</button>
      )}
    </form>
  );
}
