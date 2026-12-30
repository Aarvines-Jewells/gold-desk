import { pushMetaConversions, saveSpend, saveStoreHours, saveTrackingNumber } from "@/app/os";
import { EmptyState } from "@/components/EmptyState";
import { Notice } from "@/components/Notice";
import { PageHeader } from "@/components/PageHeader";
import { SubmitButton } from "@/components/SubmitButton";
import { MARKETING_DESK, requireUser } from "@/lib/auth";
import { channelLabel, EXPLICIT_CHANNELS, funnelChannel } from "@/lib/channels";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { buildFunnel, type FunnelFact } from "@/lib/funnel";
import { channelRoi } from "@/lib/insights";
import { listStores, viewStoreId } from "@/lib/scope";

export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(MARKETING_DESK);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const stores = await listStores(true);
  const spend = await query<{ channel: string; amount: number }>(
    "select channel, coalesce(sum(amount),0)::float8 as amount from marketing_spend where ($1::int is null or store_id = $1) group by channel",
    [storeId],
  );
  const facts = await query<{
    channel: string; source: string; status: string; ticket_status: string | null; payout: number; market: number; answered: boolean; booked: boolean;
  }>(
    `select l.channel, l.source, l.status, t.status as ticket_status, coalesce(t.total, 0)::float8 as payout,
            coalesce((select sum((it.calc->>'marketValue')::float8) from ticket_items it
                       where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end), 0)::float8 as market,
            exists (select 1 from call_logs c where c.lead_id = l.id and c.outcome in ('answered','booked_visit','transferred')) as answered,
            (l.status in ('booked','won') or exists (select 1 from appointments a where a.lead_id = l.id and a.status <> 'cancelled')) as booked
       from leads l
       left join tickets t on t.id = l.ticket_id
      where ($1::int is null or l.store_id = $1)`,
    [storeId],
  );
  const spendOf = new Map(spend.map((s) => [funnelChannel(s.channel, s.channel), Number(s.amount)]));
  const funnelFacts: FunnelFact[] = facts.map((f) => {
    return {
      channel: f.channel,
      source: f.source,
      answered: Boolean(f.answered),
      booked: Boolean(f.booked),
      signed: f.ticket_status === "signed" || f.status === "won",
      payout: Number(f.payout),
      margin: Number(f.market) - Number(f.payout),
      spend: 0,
    };
  });
  // Attach each channel's spend once, on the first fact for that channel.
  const seenSpend = new Set<string>();
  for (const f of funnelFacts) {
    const key = funnelChannel(f.channel, f.source);
    if (!seenSpend.has(key)) {
      f.spend = spendOf.get(key) ?? 0;
      seenSpend.add(key);
    }
  }
  const funnel = buildFunnel(funnelFacts);
  const roi = channelRoi(funnel.map((r) => ({
    channel: r.channel, leads: r.leads, won: r.ticketsSigned, revenue: r.payout, spend: r.spend,
  })));
  const numbers = await query<{ id: number; phone: string; channel: string; campaign_label: string; active: boolean; store: string }>(
    `select t.id, t.phone, t.channel, t.campaign_label, t.active, s.name as store
       from tracking_numbers t join stores s on s.id = t.store_id
      where ($1::int is null or t.store_id = $1)
      order by t.id`,
    [storeId],
  );
  const hours = await query<{ id: number; name: string; hours: string }>(
    "select id, name, hours from stores where ($1::int is null or id = $1) order by id",
    [storeId],
  );
  return (
    <>
      <PageHeader title="Marketing" description="Leads, answered calls, booked visits and signed purchases by channel. Cost per lead and cost per signed sale use the spend you enter." />
      <Notice error={error} saved={saved} />
      <ul className="mb-4 space-y-2 text-sm">
        {funnel.map((r) => (
          <li key={r.channel} className="card">
            <p className="font-semibold">{channelLabel(r.channel)}</p>
            <p>{r.leads} leads · {r.callsAnswered} calls answered · {r.visitsBooked} visits booked · {r.ticketsSigned} tickets signed</p>
            <p>Payout {inr(r.payout)} · net margin {inr(r.margin)}</p>
            <p>Spend {inr(r.spend)} · cost per lead {r.cpl === null ? "—" : inr(r.cpl)} · cost per acquisition {r.cpa === null ? "—" : inr(r.cpa)}</p>
          </li>
        ))}
        {funnel.length === 0 && <li><EmptyState title="No enquiries yet" body="New leads from calls, WhatsApp and the rate board will land here." href="/app/leads" action="Open leads" /></li>}
      </ul>
      {roi.length > 0 && (
        <p className="mb-4 text-xs text-stone-500">Signed revenue per rupee spent: {roi.map((r) => `${channelLabel(r.channel)} ${r.revenuePerRupee ?? "—"}`).join(" · ")}</p>
      )}
      <div className="mb-4 flex flex-wrap gap-2">
        <a className="btn" href="/app/marketing/export/google">Google Ads conversions CSV</a>
        <a className="btn-ghost" href="/app/marketing/export/meta">Meta offline events CSV</a>
        <form action={pushMetaConversions}><SubmitButton className="btn-ghost" pendingText="Sending…">Push Meta Conversions API</SubmitButton></form>
      </div>
      {storeId && (
        <form action={saveSpend} className="card mb-4 grid gap-2 sm:grid-cols-2">
          <label className="text-xs">Channel<input className="input" name="channel" required placeholder="google_ads" /></label>
          <label className="text-xs">Month<input className="input" name="month" type="month" required /></label>
          <label className="text-xs">Amount spent<input className="input" name="amount" inputMode="decimal" required /></label>
          <label className="text-xs">Note<input className="input" name="note" /></label>
          <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Add spend</SubmitButton></div>
        </form>
      )}
      <section className="card mb-4">
        <h2 className="mb-1 font-semibold">Tracking numbers</h2>
        <p className="mb-3 text-xs text-stone-500">Map each Exotel or Plivo virtual number to a branch and a marketing source. The dialled number on an inbound call sets the lead channel.</p>
        <ul className="mb-3 space-y-1 text-sm">
          {numbers.map((n) => <li key={n.id}>{n.phone} · {channelLabel(n.channel)} · {n.store}{n.campaign_label ? ` · ${n.campaign_label}` : ""}{n.active ? "" : " · off"}</li>)}
          {numbers.length === 0 && <li className="text-stone-500">No tracking numbers yet.</li>}
        </ul>
        <form action={saveTrackingNumber} className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs">Virtual number<input className="input" name="phone" required inputMode="tel" /></label>
          <label className="text-xs">Branch
            <select className="input" name="store_id">{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label className="text-xs">Channel
            <select className="input" name="channel">{EXPLICIT_CHANNELS.map((c) => <option key={c} value={c}>{channelLabel(c)}</option>)}</select>
          </label>
          <label className="text-xs">Campaign label<input className="input" name="campaign_label" placeholder="GMB Gurugram" /></label>
          <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Save tracking number</SubmitButton></div>
        </form>
      </section>
      <section className="card">
        <h2 className="mb-1 font-semibold">Branch hours for the calling agent</h2>
        <p className="mb-3 text-xs text-stone-500">These hours are returned with live rates on the public rates feed.</p>
        {hours.map((s) => (
          <form key={s.id} action={saveStoreHours} className="mb-2 grid gap-2 sm:grid-cols-2">
            <input type="hidden" name="store_id" value={s.id} />
            <p className="col-span-2 text-sm font-medium">{s.name}</p>
            <label className="col-span-2 text-xs">Hours<input className="input" name="hours" defaultValue={s.hours} placeholder="Mon–Sat 10:00–19:00" /></label>
            <div className="col-span-2"><SubmitButton className="btn-ghost" pendingText="Saving…">Save hours</SubmitButton></div>
          </form>
        ))}
      </section>
    </>
  );
}
