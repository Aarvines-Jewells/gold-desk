import Link from "next/link";
import { notFound } from "next/navigation";
import { linkEnquiryTicket, recordSeizure, recoverSeizure, returnSeizure, setEnquiryStatus } from "@/app/police";
import { Notice } from "@/components/Notice";
import { PhotoInput } from "@/components/PhotoInput";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";

export default async function EnquiryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireUser(SENIOR);
  const { id } = await params;
  const { error } = await searchParams;
  const [e] = await query<{ id: number; asked_on: string; station: string; officer_name: string; officer_rank: string; fir_number: string; notice_type: string; items_asked: string; status: string; note: string }>(
    "select id, asked_on::text, station, officer_name, officer_rank, fir_number, notice_type, items_asked, status, note from police_enquiries where id = $1",
    [Number(id)],
  );
  if (!e) notFound();
  const tickets = await query<{ id: number; number: string; customer_name: string; total: number | null; seized_at: Date | null }>(
    `select t.id, t.number, t.customer_name, t.total, t.seized_at from police_enquiry_tickets x join tickets t on t.id = x.ticket_id where x.enquiry_id = $1`,
    [e.id],
  );
  const seizures = await query<{ id: number; memo_number: string; cost: number; treatment: string; recovered: number; returned_at: Date | null; number: string }>(
    `select s.id, s.memo_number, s.cost, s.treatment, s.recovered::float8 as recovered, s.returned_at, t.number
       from seizures s join tickets t on t.id = s.ticket_id where s.enquiry_id = $1 order by s.id`,
    [e.id],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">{e.fir_number}</h1>
      <p className="mb-3 text-sm text-stone-600">{e.asked_on} · {e.station} · {e.officer_rank} {e.officer_name} · {e.notice_type} · {e.status}</p>
      <Notice error={error} />
      {e.items_asked && <p className="card mb-3 text-sm">{e.items_asked}</p>}
      <p className="mb-3"><a className="btn" href={`/app/police/${e.id}/pack`}>Download the records pack (PDF)</a></p>
      <form action={setEnquiryStatus} className="mb-4 flex gap-2">
        <input type="hidden" name="enquiry_id" value={e.id} />
        <select className="input" name="status" defaultValue={e.status}>
          {["open", "documents_given", "seized", "closed", "returned"].map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <SubmitButton className="btn-ghost" pendingText="Saving…">Update status</SubmitButton>
      </form>
      <form action={linkEnquiryTicket} className="card mb-4 flex gap-2">
        <input type="hidden" name="enquiry_id" value={e.id} />
        <input className="input" name="ticket_id" inputMode="numeric" placeholder="Ticket id to link" required />
        <SubmitButton className="btn" pendingText="Saving…">Link and hold</SubmitButton>
      </form>
      <ul className="mb-4 space-y-2 text-sm">
        {tickets.map((t) => (
          <li key={t.id} className="card">
            <Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${t.id}`}>{t.number}</Link> · {t.customer_name} · {t.total ? inr(t.total) : ""} {t.seized_at ? "· Seized" : ""}
            {!t.seized_at && (
              <form action={recordSeizure} className="mt-2 grid grid-cols-2 gap-2">
                <input type="hidden" name="enquiry_id" value={e.id} />
                <input type="hidden" name="ticket_id" value={t.id} />
                <input className="input" name="memo_number" placeholder="Seizure memo number" required />
                <select className="input" name="treatment"><option value="loss">Write off as a loss</option><option value="receivable">Due back from the seller</option></select>
                <input className="input col-span-2" name="note" placeholder="What was handed over" />
                <div className="col-span-2"><PhotoInput name="memo" label="Photo of the seizure memo" camera="environment" onFile={false} /></div>
                <SubmitButton className="btn col-span-2" pendingText="Saving…">Record the seizure</SubmitButton>
              </form>
            )}
          </li>
        ))}
      </ul>
      {seizures.map((s) => (
        <section key={s.id} className="card mb-3 text-sm">
          <p className="font-semibold">{s.number} · memo {s.memo_number} · {s.treatment} · {inr(s.cost)}{s.returned_at ? " · returned" : ""}</p>
          {s.treatment === "receivable" && !s.returned_at && <p>Recovered {inr(Number(s.recovered))}.</p>}
          {s.treatment === "receivable" && !s.returned_at && (
            <form action={recoverSeizure} className="mt-2 flex gap-2">
              <input type="hidden" name="seizure_id" value={s.id} />
              <input className="input" name="amount" inputMode="numeric" placeholder="Amount recovered" />
              <SubmitButton className="btn-ghost" pendingText="Saving…">Record recovery</SubmitButton>
            </form>
          )}
          {!s.returned_at && (
            <form action={returnSeizure} className="mt-2">
              <input type="hidden" name="seizure_id" value={s.id} />
              <SubmitButton className="btn-ghost" pendingText="Saving…">Gold was returned to us</SubmitButton>
            </form>
          )}
        </section>
      ))}
    </>
  );
}
