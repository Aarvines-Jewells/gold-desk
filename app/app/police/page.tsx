import Link from "next/link";
import { openEnquiry } from "@/app/police";
import { Notice } from "@/components/Notice";
import { PhotoInput } from "@/components/PhotoInput";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";

export default async function PolicePage({ searchParams }: { searchParams: Promise<{ error?: string; q?: string }> }) {
  await requireUser(SENIOR);
  const { error, q = "" } = await searchParams;
  const enquiries = await query<{ id: number; asked_on: string; station: string; officer_name: string; fir_number: string; status: string }>(
    "select id, asked_on::text, station, officer_name, fir_number, status from police_enquiries order by id desc limit 50",
  );
  const term = q.trim();
  const hits = term ? await query<{ id: number; number: string; customer_name: string; status: string; lot: string | null }>(
    `select t.id, t.number, t.customer_name, t.status,
            (select l.status from lot_tickets lt join lots l on l.id = lt.lot_id where lt.ticket_id = t.id) as lot
       from tickets t
       left join ticket_kyc k on k.ticket_id = t.id
      where t.number ilike $1 or t.customer_name ilike $1 or t.phone ilike $1 or coalesce(k.id_number, '') ilike $1
         or exists (select 1 from ticket_items it where it.ticket_id = t.id and it.description ilike $1)
      order by t.id desc limit 30`,
    ["%" + term.replace(/[\\%_]/g, "\\$&") + "%"],
  ) : [];
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Police enquiries</h1>
      <p className="mb-4 text-sm text-stone-600">For the owner and managers. Record the written request, search our records, and book a seizure. Do not call the seller.</p>
      <Notice error={error} />
      <form className="mb-4 flex gap-2" role="search">
        <input className="input" name="q" defaultValue={q} placeholder="Name, phone, ID, item or ticket" />
        <button className="btn-ghost">Search</button>
      </form>
      {hits.length > 0 && (
        <ul className="mb-4 space-y-2 text-sm">
          {hits.map((h) => (
            <li key={h.id} className="card"><Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${h.id}`}>{h.number}</Link> · {h.customer_name} · {h.status}{h.lot ? ` · lot ${h.lot}` : ""}</li>
          ))}
        </ul>
      )}
      <ul className="mb-4 space-y-2 text-sm">
        {enquiries.map((e) => (
          <li key={e.id}><Link className="card block" href={`/app/police/${e.id}`}>{e.asked_on} · {e.station} · {e.officer_name} · {e.fir_number} · {e.status}</Link></li>
        ))}
      </ul>
      <form action={openEnquiry} className="card grid gap-2">
        <h2 className="font-semibold">Log a request</h2>
        <label className="text-xs">Date<input className="input" type="date" name="asked_on" required defaultValue={todayIST()} /></label>
        <label className="text-xs">Police station<input className="input" name="station" required /></label>
        <label className="text-xs">Officer<input className="input" name="officer_name" required /></label>
        <label className="text-xs">Rank<input className="input" name="officer_rank" required /></label>
        <label className="text-xs">FIR or notice number<input className="input" name="fir_number" required /></label>
        <label className="text-xs">Notice
          <select className="input" name="notice_type"><option value="s94">Produce records (BNSS s.94)</option><option value="s106">Seizure (BNSS s.106)</option><option value="other">Other written request</option></select>
        </label>
        <label className="text-xs">What they asked for<textarea className="input" name="items_asked" rows={2} /></label>
        <label className="text-xs">Note<input className="input" name="note" /></label>
        <PhotoInput name="notice" label="Photo of the written notice" camera="environment" onFile={false} />
        <SubmitButton className="btn" pendingText="Saving…">Open the enquiry</SubmitButton>
      </form>
    </>
  );
}
