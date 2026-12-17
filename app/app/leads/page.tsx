import { followUp, saveLead } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(SENIOR);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const leads = await query<{
    id: number; name: string; phone: string; channel: string; status: string; source: string; next_follow_up: string | null; notes: string; marketing_consent: boolean; pincode: string;
  }>(
    `select id, name, phone, channel, status, source, next_follow_up::text, notes, marketing_consent, pincode
       from leads where ($1::int is null or store_id = $1) order by id desc limit 80`,
    [storeId],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Enquiries</h1>
      <p className="mb-4 text-sm text-stone-600">Walk-in, call, WhatsApp, doorstep or the public rate board. Marketing consent is separate from keeping the enquiry so you can call them back about this sale.</p>
      <Notice error={error} saved={saved} />
      {storeId && (
        <form action={saveLead} className="card mb-4 grid grid-cols-2 gap-2">
          <label className="text-xs">Name<input className="input" name="name" required /></label>
          <label className="text-xs">Phone<input className="input" name="phone" required /></label>
          <label className="text-xs">Came in by
            <select className="input" name="channel">
              <option value="walkin">Walk-in</option><option value="call">Call</option><option value="whatsapp">WhatsApp</option><option value="doorstep">Doorstep</option>
            </select>
          </label>
          <label className="text-xs">Source<input className="input" name="source" placeholder="google, referral…" /></label>
          <label className="text-xs">Area<input className="input" name="area" /></label>
          <label className="text-xs">PIN<input className="input" name="pincode" inputMode="numeric" maxLength={6} /></label>
          <label className="text-xs">Follow up<input className="input" type="date" name="next_follow_up" defaultValue={todayIST()} /></label>
          <label className="col-span-2 text-xs">Notes<input className="input" name="notes" /></label>
          <label className="col-span-2 flex items-start gap-2 text-sm"><input type="checkbox" name="marketing_consent" className="mt-1 size-4" /><span>They agree to offers, not only this enquiry.</span></label>
          <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Add enquiry</SubmitButton></div>
        </form>
      )}
      <ul className="space-y-2">
        {leads.map((l) => (
          <li key={l.id} className="card text-sm">
            <p className="font-semibold">{l.name} · {l.phone}</p>
            <p className="text-stone-600">{l.channel} · {l.source} · {l.status}{l.pincode ? ` · ${l.pincode}` : ""}{l.marketing_consent ? " · offers allowed" : ""}{l.next_follow_up ? ` · follow up ${l.next_follow_up}` : ""}</p>
            {l.notes && <p>{l.notes}</p>}
            <form action={followUp} className="mt-2 grid grid-cols-2 gap-2">
              <input type="hidden" name="lead_id" value={l.id} />
              <input className="input col-span-2" name="note" placeholder="What was said" required />
              <select className="input" name="status" defaultValue={l.status}>
                {["new", "contacted", "booked", "won", "lost"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input className="input" type="date" name="next_follow_up" />
              <div className="col-span-2"><SubmitButton className="btn-ghost" pendingText="Saving…">Save follow-up</SubmitButton></div>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
