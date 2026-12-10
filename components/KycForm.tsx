"use client";

import { useActionState } from "react";
import { saveKyc } from "@/app/compliance";
import { ID_TYPES } from "@/lib/rules";
import { PhotoInput } from "./PhotoInput";

/** The customer identity form. `initial` is what is already saved, or details copied from an earlier visit. */
export function KycForm({
  ticketId, initial, hasIdPhoto, hasPhoto,
}: { ticketId: number; initial: Record<string, string>; hasIdPhoto: boolean; hasPhoto: boolean }) {
  const [state, action, pending] = useActionState(saveKyc, null);
  const v = state?.values ?? initial;
  const on = (k: string) => v[k] === "on";
  return (
    <>
      {state?.error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      <form action={action} className="grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="ticket_id" value={ticketId} />
        {/* The key makes the typed fields come back after a rejected save. Photos sit outside it and are kept. */}
        <div className="contents" key={JSON.stringify(v)}>
          <div>
            <label className="label" htmlFor="legal_name">Full name as on the ID</label>
            <input className="input" id="legal_name" name="legal_name" required minLength={3} maxLength={80} defaultValue={v.legal_name} />
          </div>
          <div>
            <label className="label" htmlFor="dob">Date of birth</label>
            <input className="input" id="dob" name="dob" type="date" required defaultValue={v.dob} />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="kyc_address">Home address</label>
            <textarea className="input" id="kyc_address" name="address" rows={2} required minLength={10} maxLength={300} defaultValue={v.address} />
          </div>
          <div>
            <label className="label" htmlFor="id_type">ID shown</label>
            <select className="input" id="id_type" name="id_type" defaultValue={v.id_type || "pan"}>
              {Object.entries(ID_TYPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="id_number">ID number</label>
            <input className="input uppercase" id="id_number" name="id_number" required maxLength={30} autoCapitalize="characters" autoComplete="off" defaultValue={v.id_number} />
            <p className="mt-1 text-xs text-stone-500">Never type a full Aadhaar number here.</p>
          </div>
          <div>
            <label className="label" htmlFor="aadhaar_last4">Aadhaar, last 4 digits only (optional)</label>
            <input className="input" id="aadhaar_last4" name="aadhaar_last4" inputMode="numeric" maxLength={4} pattern="[0-9]{4}" autoComplete="off" defaultValue={v.aadhaar_last4} />
          </div>
          <label className="flex items-start gap-2 self-end text-sm">
            <input type="checkbox" name="aadhaar_consent" className="mt-1 size-4" defaultChecked={on("aadhaar_consent")} />
            <span>The customer chose to share these Aadhaar digits. It is not compulsory.</span>
          </label>
        </div>
        <PhotoInput name="id_image" label="Photo of the ID" camera="environment" onFile={hasIdPhoto} />
        <PhotoInput name="customer_photo" label="Photo of the customer, taken now" camera="user" onFile={hasPhoto} />
        <div className="space-y-2 sm:col-span-2" key={"c" + JSON.stringify(v)}>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="data_consent" required className="mt-1 size-4" defaultChecked={on("data_consent")} />
            <span>Customer: I agree that my name, address, ID details and photo are recorded and kept as the purchase record for this sale.</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="original_seen" className="mt-1 size-4" defaultChecked={on("original_seen")} />
            <span>Staff: I saw the original ID, and the photo and name on it match the person selling the gold.</span>
          </label>
        </div>
        <div className="sm:col-span-2">
          <button className="btn" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Save KYC"}</button>
        </div>
      </form>
    </>
  );
}
