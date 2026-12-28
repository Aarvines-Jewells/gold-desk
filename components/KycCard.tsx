import type { Kyc, Ticket } from "@/lib/data";
import { when } from "@/lib/format";
import { ID_TYPES, kycMissing, mask } from "@/lib/rules";
import { reuseKyc } from "@/app/compliance";
import { Form97Form } from "./Form97Form";
import { KycForm } from "./KycForm";
import { SubmitButton } from "./SubmitButton";

/** The customer's identity record on a ticket: what is on file, what is missing, and the form to fill it in. */
export function KycCard({
  ticket, kyc, earlier, canWrite, senior,
}: { ticket: Ticket; kyc: Kyc | null; earlier: (Kyc & { number: string }) | null; canWrite: boolean; senior: boolean }) {
  const missing = kycMissing(kyc);
  const complete = missing.length === 0;
  // After the customer has signed, a complete record is left as it was.
  const editable = canWrite && (ticket.status === "draft" || ((ticket.status === "melting" || ticket.status === "signed") && !complete));
  // A returning customer's saved record can be reused as it is; the form is only for details that changed.
  const source = kyc ?? earlier;
  const initial: Record<string, string> = source
    ? {
        legal_name: source.legal_name, dob: source.dob, address: source.address, id_type: source.id_type, id_number: source.id_number,
        aadhaar_last4: kyc?.aadhaar_last4 ?? "", aadhaar_consent: kyc?.aadhaar_consent ? "on" : "",
        data_consent: kyc?.data_consent ? "on" : "", original_seen: kyc?.verified_by ? "on" : "",
      }
    : { legal_name: ticket.customer_name, address: ticket.address ?? "" };
  const form = <KycForm ticketId={ticket.id} initial={initial} hasIdPhoto={!!kyc?.id_file} hasPhoto={!!kyc?.photo_file} />;
  const photo = (id: number | null, label: string) =>
    !id ? <span className="text-red-700">missing</span>
    : senior ? <a className="text-amber-800 underline" href={`/app/files/${id}`} target="_blank">{label}</a>
    : <span>on file</span>;
  return (
    <section className="card mb-4" id="kyc">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Customer KYC</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${complete ? "bg-green-100 text-green-900" : "bg-red-100 text-red-900"}`}>
          {complete ? "Complete" : "Not complete"}
        </span>
      </div>
      {kyc?.pan_status && <p className="mb-2 text-xs text-stone-600">PAN check: {kyc.pan_status}{kyc.pan_name ? ` · ${kyc.pan_name}` : ""}{kyc.pan_provider ? ` · ${kyc.pan_provider}` : ""}</p>}
      {!complete && (
        <p className="mb-3 text-sm text-stone-600">
          The customer cannot sign and cannot be paid until this is complete. Still needed: {missing.join(", ").toLowerCase()}.
        </p>
      )}
      {kyc && (
        <dl className="mb-3 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          <div><dt className="inline text-stone-500">Name on ID: </dt><dd className="inline font-medium">{kyc.legal_name}</dd></div>
          <div><dt className="inline text-stone-500">Date of birth: </dt><dd className="inline">{kyc.dob.split("-").reverse().join("-")}</dd></div>
          <div className="sm:col-span-2"><dt className="inline text-stone-500">Address: </dt><dd className="inline">{kyc.address}</dd></div>
          <div><dt className="inline text-stone-500">{ID_TYPES[kyc.id_type]}: </dt><dd className="inline tabular-nums">{mask(kyc.id_number)}</dd></div>
          {kyc.aadhaar_last4 && <div><dt className="inline text-stone-500">Aadhaar ending: </dt><dd className="inline tabular-nums">{kyc.aadhaar_last4}</dd></div>}
          <div><dt className="inline text-stone-500">ID photo: </dt><dd className="inline">{photo(kyc.id_file, "view")}</dd></div>
          <div><dt className="inline text-stone-500">Customer photo: </dt><dd className="inline">{photo(kyc.photo_file, "view")}</dd></div>
          <div><dt className="inline text-stone-500">Form 97: </dt><dd className="inline">{kyc.form97_file ? photo(kyc.form97_file, "view declaration") : "not on file"}</dd></div>
          <div className="sm:col-span-2">
            <dt className="inline text-stone-500">Original ID seen: </dt>
            <dd className="inline">{kyc.verified_by ? `${kyc.verified_by_name}, ${kyc.verified_at ? when(kyc.verified_at) : ""}` : <span className="text-red-700">not confirmed</span>}</dd>
          </div>
        </dl>
      )}
      {editable && !kyc && earlier ? (
        <>
          <div className="mb-3 rounded-xl border border-green-300 bg-green-50 p-3" id="saved-kyc">
            <p className="font-semibold text-green-900">Returning customer: KYC is already saved</p>
            <p className="mb-2 text-sm text-green-900">From {earlier.number}, the last visit on this phone number. Nothing needs to be typed or photographed again.</p>
            <dl className="mb-3 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
              <div><dt className="inline text-stone-600">Name on ID: </dt><dd className="inline font-medium">{earlier.legal_name}</dd></div>
              <div><dt className="inline text-stone-600">Date of birth: </dt><dd className="inline">{earlier.dob.split("-").reverse().join("-")}</dd></div>
              <div className="sm:col-span-2"><dt className="inline text-stone-600">Address: </dt><dd className="inline">{earlier.address}</dd></div>
              <div><dt className="inline text-stone-600">{ID_TYPES[earlier.id_type]}: </dt><dd className="inline tabular-nums">{mask(earlier.id_number)}</dd></div>
              <div><dt className="inline text-stone-600">Photos: </dt><dd className="inline">ID and customer on file</dd></div>
            </dl>
            <form action={reuseKyc} className="space-y-3">
              <input type="hidden" name="ticket_id" value={ticket.id} />
              <a className="btn-ghost w-full sm:w-auto" href={`/app/files/${earlier.photo_file}?for=${ticket.id}`} target="_blank">View the saved customer photo</a>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="same_person" required className="mt-1 size-4 shrink-0" />
                <span>Staff: this is the same person as the saved photo, their details have not changed, and they agree to the saved record being used for this sale.</span>
              </label>
              <SubmitButton className="btn w-full sm:w-auto" pendingText="Saving…">Use the saved KYC</SubmitButton>
            </form>
          </div>
          <details>
            <summary className="cursor-pointer py-2 text-sm font-medium text-amber-800">Details changed or a different person? Enter KYC again</summary>
            <div className="mt-3">{form}</div>
          </details>
        </>
      ) : editable && (complete ? <details><summary className="cursor-pointer py-2 text-sm font-medium text-amber-800">Change KYC details</summary><div className="mt-3">{form}</div></details> : form)}
      {!editable && !kyc && <p className="text-sm text-stone-500">No KYC was recorded on this ticket.</p>}
      {canWrite && (ticket.status === "draft" || ticket.status === "melting") && (
        <Form97Form ticketId={ticket.id} onFile={!!kyc?.form97_file} />
      )}
    </section>
  );
}
