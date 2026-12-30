import { replyToLead } from "@/app/followups";
import { followUp, saveLead } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { LEADS_DESK, requireUser } from "@/lib/auth";
import { channelLabel } from "@/lib/channels";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(LEADS_DESK);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const leads = await query<{
    id: number; name: string; phone: string; channel: string; status: string; source: string; next_follow_up: string | null; notes: string; marketing_consent: boolean; pincode: string;
    gclid: string; fbclid: string;
  }>(
    `select id, name, phone, channel, status, source, next_follow_up::text, notes, marketing_consent, pincode, gclid, fbclid
       from leads where ($1::int is null or store_id = $1) order by id desc limit 80`,
    [storeId],
  );
  const calls = await query<{
    id: number; lead_id: number | null; provider: string; from_number: string; to_number: string; outcome: string; duration_sec: number | null;
    recording_url: string; transcript: string; summary: string; ai_handled: boolean; created_at: Date;
  }>(
    `select id, lead_id, provider, from_number, to_number, outcome, duration_sec, recording_url, transcript, summary, ai_handled, created_at
       from call_logs where lead_id is not null and ($1::int is null or store_id = $1) order by id desc limit 200`,
    [storeId],
  );
  const callsOf = new Map<number, typeof calls>();
  for (const c of calls) {
    if (!c.lead_id) continue;
    callsOf.set(c.lead_id, [...(callsOf.get(c.lead_id) ?? []), c]);
  }
  const messages = await query<{ id: number; lead_id: number; direction: string; channel: string; body: string; created_at: Date }>(
    `select m.id, m.lead_id, m.direction, m.channel, m.body, m.created_at
       from lead_messages m join leads l on l.id = m.lead_id
      where ($1::int is null or l.store_id = $1)
      order by m.id`,
    [storeId],
  );
  const threadOf = new Map<number, typeof messages>();
  for (const m of messages) threadOf.set(m.lead_id, [...(threadOf.get(m.lead_id) ?? []), m]);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Enquiries</h1>
      <p className="mb-4 text-sm text-stone-600">Walk-in, call, WhatsApp, doorstep or the public rate board. Marketing consent is separate from keeping the enquiry so you can call them back about this sale.</p>
      <Notice error={error} saved={saved} />
      {storeId && (
        <form action={saveLead} className="card mb-4 grid gap-2 sm:grid-cols-2">
          <label className="text-xs">Name<input className="input" name="name" required /></label>
          <label className="text-xs">Phone<input className="input" name="phone" required /></label>
          <label className="text-xs">Came in by
            <select className="input" name="channel">
              <option value="walk_in">Walk-in</option>
              <option value="direct_call">Call</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="doorstep">Doorstep</option>
              <option value="gmb">Google Business Profile</option>
              <option value="google_ads">Google Ads</option>
              <option value="meta_ads">Meta Ads</option>
              <option value="instagram">Instagram</option>
              <option value="website">Website</option>
              <option value="referral">Referral</option>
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
            <p className="text-stone-600">{channelLabel(l.channel)} · {l.source} · {l.status}{l.pincode ? ` · ${l.pincode}` : ""}{l.marketing_consent ? " · offers allowed" : ""}{l.next_follow_up ? ` · follow up ${l.next_follow_up}` : ""}</p>
            {(l.gclid || l.fbclid) && <p className="text-xs text-stone-500">{l.gclid ? `gclid ${l.gclid}` : ""}{l.gclid && l.fbclid ? " · " : ""}{l.fbclid ? `fbclid ${l.fbclid}` : ""}</p>}
            {l.notes && <p>{l.notes}</p>}
            {(callsOf.get(l.id) ?? []).map((c) => (
              <div key={c.id} className="mt-2 rounded-lg border border-stone-200 p-2">
                <p className="font-medium">{c.provider} · {c.outcome || "logged"}{c.ai_handled ? " · AI agent" : ""}{c.duration_sec !== null ? ` · ${c.duration_sec}s` : ""}</p>
                <p className="text-xs text-stone-500">{c.from_number} → {c.to_number}</p>
                {c.summary && <p>{c.summary}</p>}
                {c.recording_url && <audio className="mt-1 w-full" controls src={c.recording_url} preload="none" />}
                {c.transcript && <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-xs text-stone-700">{c.transcript}</pre>}
              </div>
            ))}
            <div className="mt-2 rounded-lg border border-stone-200 p-2">
              <p className="mb-1 text-xs font-semibold text-stone-500">Conversation</p>
              {(threadOf.get(l.id) ?? []).length === 0 && <p className="text-xs text-stone-500">No WhatsApp or Instagram messages yet.</p>}
              <ul className="space-y-1">
                {(threadOf.get(l.id) ?? []).map((m) => (
                  <li key={m.id} className={m.direction === "outbound" ? "text-right" : ""}>
                    <span className="text-xs text-stone-500">{m.direction} · {m.channel}</span>
                    <p>{m.body}</p>
                  </li>
                ))}
              </ul>
              <form action={replyToLead} className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="lead_id" value={l.id} />
                <input className="input flex-1" name="body" placeholder="Reply on WhatsApp" required />
                <SubmitButton className="btn" pendingText="Sending…">Send reply</SubmitButton>
              </form>
            </div>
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
