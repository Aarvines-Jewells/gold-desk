import type { Kyc, Ticket } from "@/lib/data";
import { when } from "@/lib/format";
import { ID_TYPES, kycMissing, mask } from "@/lib/rules";
import { KycForm } from "./KycForm";

/** The customer's identity record on a ticket: what is on file, what is missing, and the form to fill it in. */
export function KycCard({
  ticket, kyc, earlier, canWrite, senior,
}: { ticket: Ticket; kyc: Kyc | null; earlier: (Kyc & { number: string }) | null; canWrite: boolean; senior: boolean }) {
  const missing = kycMissing(kyc);
  const complete = missing.length === 0;
  // After the customer has signed, a complete record is left as it was.
  const editable = canWrite && (ticket.status === "draft" || ((ticket.status === "melting" || ticket.status === "signed") && !complete));
  // Details from an earlier visit save typing. Consents, photos and the Aadhaar digits are asked for afresh each time.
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
          <div className="sm:col-span-2">
            <dt className="inline text-stone-500">Original ID seen: </dt>
            <dd className="inline">{kyc.verified_by ? `${kyc.verified_by_name}, ${kyc.verified_at ? when(kyc.verified_at) : ""}` : <span className="text-red-700">not confirmed</span>}</dd>
          </div>
        </dl>
      )}
      {editable && !kyc && earlier && (
        <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Details copied from {earlier.number}, the last visit on this phone number. Check them against the ID and take fresh photos.
        </p>
      )}
      {editable && (complete ? <details><summary className="cursor-pointer text-sm font-medium text-amber-800">Change KYC details</summary><div className="mt-3">{form}</div></details> : form)}
      {!editable && !kyc && <p className="text-sm text-stone-500">No KYC was recorded on this ticket.</p>}
    </section>
  );
}
