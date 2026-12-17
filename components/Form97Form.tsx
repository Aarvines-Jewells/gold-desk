"use client";

import { useActionState } from "react";
import { uploadForm97 } from "@/app/compliance";
import { PhotoInput } from "./PhotoInput";

/** Photo of the signed Form 97. Shown even after the rest of KYC is locked. */
export function Form97Form({ ticketId, onFile }: { ticketId: number; onFile: boolean }) {
  const [state, action, pending] = useActionState(uploadForm97, null);
  return (
    <form action={action} className="mt-3 space-y-2 border-t border-stone-200 pt-3">
      {state?.error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      <input type="hidden" name="ticket_id" value={ticketId} />
      <p className="text-sm text-stone-600">
        Signed Form 97. This is required before the customer signs when the payout is above Rs 2,00,000 and they have no PAN.
        {onFile ? " One is already on file. A new photo is kept as well." : ""}
      </p>
      <PhotoInput name="form97" label="Photo of the signed Form 97" camera="environment" onFile={onFile} />
      <button className="btn" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Save Form 97"}</button>
    </form>
  );
}
