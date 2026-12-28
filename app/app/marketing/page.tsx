import { pushMetaConversions, saveSpend, saveStoreHours, saveTrackingNumber, setTrackingActive } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { channelLabel, funnelChannel, FUNNEL_CHANNELS } from "@/lib/channels";
import { funnelRows } from "@/lib/conversions";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { viewStoreId } from "@/lib/scope";

export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(["owner"]);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const spend = await query<{ channel: string; amount: number }>(
    "select channel, coalesce(sum(amount),0)::float8 as amount from marketing_spend where ($1::int is null or store_id = $1) group by channel",
    [storeId],
  );
  const leads = await query<{
    channel: string; source: string; leads: number; booked: number; won: number; payout: number; margin: number;
  }>(
    `select l.channel, l.source, count(*)::int as leads,
            count(*) filter (where l.status in ('booked','won') or exists (select 1 from appointments a where a.lead_id = l.id))::int as booked,
            count(*) filter (where l.status = 'won' or t.status = 'signed')::int as won,
            coalesce(sum(t.total) filter (where t.status = 'signed'), 0)::float8 as payout,
            coalesce(sum(m.market - t.total) filter (where t.status = 'signed'), 0)::float8 as margin
       from leads l
       left join tickets t on t.id = l.ticket_id
       left join lateral (
         select coalesce(sum((it.calc->>'marketValue')::numeric), 0) as market
           from ticket_items it
          where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
       ) m on true
      where ($1::int is null or l.store_id = $1)
      group by l.channel, l.source`,
    [storeId],
  );
  const calls = await query<{ channel: string; answered: number }>(
    `select coalesce(l.channel, 'direct_call') as channel,
            count(*) filter (where c.outcome in ('answered','booked_visit','transferred'))::int as answered
       from call_logs c
       left join leads l on l.id = c.lead_id
      where ($1::int is null or c.store_id = $1)
      group by 1`,
    [storeId],
  );
  const spendOf = new Map<string, number>();
  for (const s of spend) {
    const key = funnelChannel(s.channel, s.channel);
    spendOf.set(key, (spendOf.get(key) ?? 0) + Number(s.amount));
  }
  const answeredOf = new Map<string, number>();
  for (const c of calls) {
    const key = funnelChannel(c.channel);
    answeredOf.set(key, (answeredOf.get(key) ?? 0) + c.answered);
  }
  const grouped = new Map<string, { leads: number; booked: number; won: number; payout: number; margin: number }>();
  for (const ch of FUNNEL_CHANNELS) grouped.set(ch, { leads: 0, booked: 0, won: 0, payout: 0, margin: 0 });
  for (const l of leads) {
    const key = funnelChannel(l.channel, l.source);
    const cur = grouped.get(key) ?? { leads: 0, booked: 0, won: 0, payout: 0, margin: 0 };
    cur.leads += l.leads;
    cur.booked += l.booked;
    cur.won += l.won;
    cur.payout += Number(l.payout);
    cur.margin += Number(l.margin);
    grouped.set(key, cur);
  }
  const funnel = funnelRows([...grouped.entries()].map(([channel, g]) => ({
    channel, leads: g.leads, callsAnswered: answeredOf.get(channel) ?? 0, visitsBooked: g.booked,
    ticketsSigned: g.won, payout: g.payout, margin: g.margin, spend: spendOf.get(channel) ?? 0,
  })));
  const numbers = await query<{ id: number; phone: string; channel: string; campaign_label: string; active: boolean; store: string }>(
    `select t.id, t.phone, t.channel, t.campaign_label, t.active, s.name as store
       from tracking_numbers t join stores s on s.id = t.store_id
      where ($1::int is null or t.store_id = $1) order by t.id`,
    [storeId],
  );
  const hours = storeId
    ? (await query<{ hours: string }>("select hours from stores where id = $1", [storeId]))[0]?.hours ?? ""
    : "";
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Marketing</h1>
      <p className="mb-4 text-sm text-stone-600">Leads, answered calls, booked visits and signed tickets for each channel. Cost figures use the spend you enter below. Export signed sales so Google Ads and Meta can optimise on actual gold sellers.</p>
      <Notice error={error} saved={saved} />
      {!storeId && <p className="card mb-4 text-sm text-stone-600">Choose one store at the top of the page to add spend, tracking numbers or store hours.</p>}
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <a className="btn" href="/app/marketing/export/google" download>Google Ads conversions CSV</a>
        <a className="btn-ghost" href="/app/marketing/export/meta" download>Meta offline events CSV</a>
        <form action={pushMetaConversions}><SubmitButton className="btn-ghost" pendingText="Sending…">Push Meta conversions</SubmitButton></form>
      </div>
      <ul className="mb-4 space-y-2 text-sm">
        {funnel.map((r) => (
          <li key={r.channel} className="card">
            <p className="font-semibold">{channelLabel(r.channel)}</p>
            <p>{r.leads} leads · {r.callsAnswered} calls answered · {r.visitsBooked} visits booked · {r.ticketsSigned} tickets signed{r.conversion !== null ? ` (${r.conversion}%)` : ""}</p>
            <p>Payout {inr(r.payout)} · net margin {inr(r.margin)}</p>
            <p>Spend {inr(r.spend)} · cost per lead {r.cpl === null ? "—" : inr(r.cpl)} · cost per signed ticket {r.cpa === null ? "—" : inr(r.cpa)}</p>
          </li>
        ))}
      </ul>
      {storeId && (
        <form action={saveSpend} className="card mb-4 grid grid-cols-2 gap-2">
          <label className="text-xs">Channel<input className="input" name="channel" required placeholder="google_ads" /></label>
          <label className="text-xs">Month<input className="input" name="month" type="month" required /></label>
          <label className="text-xs">Amount spent<input className="input" name="amount" inputMode="decimal" required /></label>
          <label className="text-xs">Note<input className="input" name="note" /></label>
          <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Add spend</SubmitButton></div>
        </form>
      )}
      {storeId && (
        <section className="card mb-4">
          <h2 className="mb-1 font-semibold">Tracking numbers</h2>
          <p className="mb-3 text-xs text-stone-500">Each virtual number (Exotel, Plivo or similar) maps to this store and a marketing source. The dialled number on an inbound call sets the channel.</p>
          <form action={saveTrackingNumber} className="mb-3 grid grid-cols-2 gap-2">
            <label className="text-xs">Number<input className="input" name="phone" required placeholder="080XXXXXXXX" /></label>
            <label className="text-xs">Channel
              <select className="input" name="channel" defaultValue="gmb">
                <option value="gmb">GMB</option>
                <option value="google_ads">Google Ads</option>
                <option value="meta_ads">Meta Ads</option>
                <option value="instagram">Instagram</option>
                <option value="website">Website</option>
                <option value="direct_call">Direct Call</option>
                <option value="whatsapp">WhatsApp</option>
              </select>
            </label>
            <label className="col-span-2 text-xs">Campaign label<input className="input" name="campaign_label" placeholder="GMB Gurugram" /></label>
            <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Save tracking number</SubmitButton></div>
          </form>
          <ul className="space-y-2 text-sm">
            {numbers.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{n.phone} · {channelLabel(n.channel)}{n.campaign_label ? ` · ${n.campaign_label}` : ""} · {n.store}{n.active ? "" : " · off"}</span>
                <form action={setTrackingActive}>
                  <input type="hidden" name="id" value={n.id} />
                  <input type="hidden" name="active" value={n.active ? "0" : "1"} />
                  <SubmitButton className="btn-ghost" pendingText="Saving…">{n.active ? "Switch off" : "Switch on"}</SubmitButton>
                </form>
              </li>
            ))}
            {numbers.length === 0 && <li className="text-stone-500">No tracking numbers yet.</li>}
          </ul>
        </section>
      )}
      {storeId && (
        <form action={saveStoreHours} className="card grid gap-2">
          <h2 className="font-semibold">Store hours for the calling agent</h2>
          <label className="text-xs">Hours<input className="input" name="hours" defaultValue={hours} placeholder="Mon–Sat 10:00–19:00" /></label>
          <SubmitButton className="btn" pendingText="Saving…">Save hours</SubmitButton>
        </form>
      )}
    </>
  );
}
