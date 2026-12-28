import "server-only";
import { query } from "./db";
import { cashBalance } from "./postings";
import { radarRows } from "./radar";
import { todayIST } from "./rules";
import { unhedgedGrams } from "./hedge-rules";
import { FUNNEL_CHANNELS, funnelChannel } from "./channels";
import { agingTotals } from "./ap-rules";
import { policeCertsDue } from "./vault-rules";
import {
  cac, conversionRate, cpl, meltOutlier, perGram, yesterdayOf, type CompareCard,
} from "./overview-rules";

const n = (v: unknown) => Number(v ?? 0);
const storeSql = (col: string) =>
  `(($${1}::int is null and coalesce((select is_test from stores where id = ${col}), false) = false) or ${col} = $1)`;

export type Overview = {
  day: string;
  yesterday: string;
  storeId: number | null;
  sales: CompareCard[];
  marketing: CompareCard[];
  leadsByChannel: { channel: string; today: number; yesterday: number; mtd: number }[];
  treasury: {
    cash: number; bank: number; vaultG: number; transitG: number; refineryG: number;
    unhedgedG: number; overdueReceivable: number; unpaidBills: number; overdueBills: number;
  };
  hr: {
    checkedIn: number; activeStaff: number; pendingLeave: number; openHandovers: number;
    meltOutliers: number; expiringPolice: number;
  };
  compliance: {
    redFlags: number; expiringScales: number; staleRates: number; negativeBalances: number; openPolice: number;
  };
};

async function salesSlice(storeId: number | null, from: string, to: string) {
  const [extra] = await query<{ draft: number; exchange: number }>(
    `select
       (select count(*)::int from tickets d
         where d.status = 'draft' and (d.created_at at time zone 'Asia/Kolkata')::date between $2::date and $3::date
           and ${storeSql("d.store_id")}) as draft,
       (select coalesce(sum(i.total),0)::float8 from invoices i
         where i.type = 'exchange' and i.status = 'issued'
           and (i.created_at at time zone 'Asia/Kolkata')::date between $2::date and $3::date
           and ${storeSql("i.store_id")}) as exchange`,
    [storeId, from, to],
  );
  const [pay] = await query<{ payout: number; signed: number; margin: number; fine: number; gross: number }>(
    `select
       coalesce(sum(t.total),0)::float8 as payout,
       count(*)::int as signed,
       coalesce(sum((
         select coalesce(sum((it.calc->>'marketValue')::numeric),0) - t.total
           from ticket_items it
          where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
       )),0)::float8 as margin,
       coalesce(sum((
         select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100),0)
           from ticket_items it
          where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
       )),0)::float8 as fine,
       coalesce(sum((
         select coalesce(sum(it.gross_weight),0)
           from ticket_items it
          where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
       )),0)::float8 as gross
     from tickets t
     where t.status = 'signed' and (t.signed_at at time zone 'Asia/Kolkata')::date between $2::date and $3::date
       and ${storeSql("t.store_id")}`,
    [storeId, from, to],
  );
  const [leads] = await query<{ n: number }>(
    `select count(*)::int as n from leads l
      where (l.created_at at time zone 'Asia/Kolkata')::date between $2::date and $3::date
        and ${storeSql("l.store_id")}`,
    [storeId, from, to],
  );
  return {
    fine: n(pay?.fine), gross: n(pay?.gross), payout: n(pay?.payout), margin: n(pay?.margin),
    signed: n(pay?.signed), draft: n(extra?.draft), exchange: n(extra?.exchange), leads: n(leads?.n),
  };
}

async function marketingSlice(storeId: number | null, from: string, to: string) {
  const leads = await query<{ channel: string; source: string; status: string }>(
    `select channel, source, status from leads
      where (created_at at time zone 'Asia/Kolkata')::date between $2::date and $3::date
        and ${storeSql("store_id")}`,
    [storeId, from, to],
  );
  const byChannel: Record<string, number> = {};
  for (const ch of FUNNEL_CHANNELS) byChannel[ch] = 0;
  let won = 0;
  for (const l of leads) {
    const ch = funnelChannel(l.channel, l.source);
    byChannel[ch] = (byChannel[ch] ?? 0) + 1;
    if (l.status === "won") won += 1;
  }
  const [calls] = await query<{ answered: number; missed: number }>(
    `select
       count(*) filter (where outcome in ('answered','booked_visit','transferred'))::int as answered,
       count(*) filter (where outcome = 'missed')::int as missed
     from call_logs
     where (created_at at time zone 'Asia/Kolkata')::date between $2::date and $3::date
       and ($1::int is null or store_id = $1)`,
    [storeId, from, to],
  );
  const [visits] = await query<{ n: number }>(
    `select count(*)::int as n from appointments
      where status <> 'cancelled' and (slot_at at time zone 'Asia/Kolkata')::date between $2::date and $3::date
        and ${storeSql("store_id")}`,
    [storeId, from, to],
  );
  const [spend] = await query<{ amount: number }>(
    `select coalesce(sum(amount),0)::float8 as amount from marketing_spend
      where month = date_trunc('month', $2::date)::date and ($1::int is null or store_id = $1 or store_id is null)`,
    [storeId, from],
  );
  return {
    leads: leads.length, won, byChannel,
    answered: n(calls?.answered), missed: n(calls?.missed), visits: n(visits?.n),
    spend: n(spend?.amount),
  };
}

export async function loadOverview(storeId: number | null): Promise<Overview> {
  const day = todayIST();
  const yesterday = yesterdayOf(day);
  const month = day.slice(0, 8) + "01";
  const [todayS, yestS, mtdS, todayM, yestM, mtdM] = await Promise.all([
    salesSlice(storeId, day, day),
    salesSlice(storeId, yesterday, yesterday),
    salesSlice(storeId, month, day),
    marketingSlice(storeId, day, day),
    marketingSlice(storeId, yesterday, yesterday),
    marketingSlice(storeId, month, day),
  ]);
  const targets = await query<{ metric: string; value: number }>(
    `select metric, value::float8 as value from founder_targets
      where month = $2::date and (($1::int is null and store_id is null) or store_id = $1)`,
    [storeId, month],
  );
  const targetOf = (metric: string) => {
    const hit = targets.find((t) => t.metric === metric);
    return hit ? n(hit.value) : null;
  };
  const card = (key: string, label: string, unit: CompareCard["unit"], pick: (s: typeof todayS) => number, t = targetOf(key)): CompareCard => ({
    key, label, unit, today: pick(todayS), yesterday: pick(yestS), mtd: pick(mtdS), target: t,
  });

  const sales: CompareCard[] = [
    card("fine_g", "Fine grams bought", "g", (s) => s.fine),
    card("gross_g", "Gross grams", "g", (s) => s.gross),
    card("payout", "Total payout", "inr", (s) => s.payout),
    card("margin", "Net margin", "inr", (s) => s.margin),
    { key: "margin_g", label: "Net margin / gram", unit: "inr", today: perGram(todayS.margin, todayS.fine), yesterday: perGram(yestS.margin, yestS.fine), mtd: perGram(mtdS.margin, mtdS.fine), target: targetOf("margin_g") },
    { key: "signed_draft", label: "Signed vs draft tickets", unit: "n", today: todayS.signed, yesterday: yestS.signed, mtd: mtdS.signed, target: targetOf("signed") },
    card("exchange", "Exchange revenue", "inr", (s) => s.exchange),
    { key: "conversion", label: "Conversion rate", unit: "pct", today: conversionRate(todayS.signed, todayS.leads), yesterday: conversionRate(yestS.signed, yestS.leads), mtd: conversionRate(mtdS.signed, mtdS.leads), target: targetOf("conversion") },
  ];

  const marketing: CompareCard[] = [
    { key: "leads", label: "Leads", unit: "n", today: todayM.leads, yesterday: yestM.leads, mtd: mtdM.leads, target: targetOf("leads") },
    { key: "answered", label: "Calls answered", unit: "n", today: todayM.answered, yesterday: yestM.answered, mtd: mtdM.answered, target: null },
    { key: "missed", label: "Calls missed", unit: "n", today: todayM.missed, yesterday: yestM.missed, mtd: mtdM.missed, target: null },
    { key: "visits", label: "Visits booked", unit: "n", today: todayM.visits, yesterday: yestM.visits, mtd: mtdM.visits, target: targetOf("visits") },
    { key: "cpl", label: "CPL", unit: "inr", today: cpl(todayM.spend, todayM.leads), yesterday: cpl(yestM.spend, yestM.leads), mtd: cpl(mtdM.spend, mtdM.leads), target: targetOf("cpl") },
    { key: "cac", label: "CAC", unit: "inr", today: cac(todayM.spend, todayM.won), yesterday: cac(yestM.spend, yestM.won), mtd: cac(mtdM.spend, mtdM.won), target: targetOf("cac") },
  ];

  const leadsByChannel = FUNNEL_CHANNELS.map((channel) => ({
    channel,
    today: todayM.byChannel[channel] ?? 0,
    yesterday: yestM.byChannel[channel] ?? 0,
    mtd: mtdM.byChannel[channel] ?? 0,
  }));

  const radar = await radarRows();
  const scoped = storeId ? radar.filter((r) => r.id === storeId) : radar;
  const cash = scoped.reduce((s, r) => s + r.cash, 0);
  const bank = scoped.reduce((s, r) => s + r.bank, 0);
  const vaultG = scoped.reduce((s, r) => s + r.vault_g, 0);
  const transitG = scoped.reduce((s, r) => s + r.transit_g, 0);
  const refineryG = scoped.reduce((s, r) => s + r.refinery_g, 0);
  const overdueReceivable = scoped.reduce((s, r) => s + r.overdue, 0);
  const hedges = await query<{ side: string; fine_g: number }>(
    "select side, fine_g::float8 as fine_g from hedge_positions where status = 'open'",
  );
  const shortG = hedges.filter((h) => h.side === "short").reduce((s, h) => s + n(h.fine_g), 0);
  const longG = hedges.filter((h) => h.side === "long").reduce((s, h) => s + n(h.fine_g), 0);
  const unhedgedG = unhedgedGrams(vaultG, transitG, refineryG, storeId ? 0 : shortG, storeId ? 0 : longG);

  const bills = await query<{ due_on: string; net_payable: number; status: string }>(
    `select due_on::text, net_payable::float8 as net_payable, status from vendor_bills
      where status = 'approved' and ($1::int is null or store_id = $1 or store_id is null)`,
    [storeId],
  );
  const aging = agingTotals(bills.map((b) => ({ due_on: b.due_on, net_payable: n(b.net_payable), status: b.status })), day);
  const unpaidBills = bills.reduce((s, b) => s + n(b.net_payable), 0);
  const overdueBills = aging["0-15"] + aging["16-30"] + aging["30+"];

  const [staff] = await query<{ active: number; checked: number }>(
    `select
       (select count(*)::int from users u where u.active and ($1::int is null or u.store_id = $1)) as active,
       (select count(*)::int from attendance a where a.day = $2::date and a.check_out is null and ($1::int is null or a.store_id = $1)) as checked`,
    [storeId, day],
  );
  const [leave] = await query<{ n: number }>(
    `select count(*)::int as n from leave_requests where status = 'pending' and ($1::int is null or store_id = $1)`,
    [storeId],
  );
  const [handover] = await query<{ n: number }>(
    `select count(*)::int as n from shift_handovers
      where (to_signed_at is null or from_signed_at is null) and ($1::int is null or store_id = $1)`,
    [storeId],
  );
  const melts = await query<{ estimate: number; melt: number }>(
    `select
       coalesce((select sum((it.gross_weight - it.deduct_weight) * it.purity / 100) from ticket_items it where it.ticket_id = t.id and it.stage = 'quote'),0)::float8 as estimate,
       coalesce((select sum((it.gross_weight - it.deduct_weight) * it.purity / 100) from ticket_items it where it.ticket_id = t.id and it.stage = 'melt'),0)::float8 as melt
     from tickets t
     where t.status = 'signed' and t.estimate_at is not null
       and (t.signed_at at time zone 'Asia/Kolkata')::date >= $2::date
       and ${storeSql("t.store_id")}`,
    [storeId, month],
  );
  const docs = await query<{ kind: string; expires_on: string | null }>(
    `select kind, expires_on::text from staff_documents where ($1::int is null or store_id = $1 or store_id is null)`,
    [storeId],
  );
  const [flags] = await query<{ n: number }>(
    `select count(*)::int as n from tickets t
      where jsonb_array_length(coalesce(t.flags, '[]'::jsonb)) > 0
        and t.flags_reviewed_by is null
        and ${storeSql("t.store_id")}`,
    [storeId],
  );
  const [scales] = await query<{ n: number }>(
    `select count(*)::int as n from devices d
      where d.active and d.kind = 'scale' and d.valid_until is not null
        and d.valid_until <= ($2::date + 30) and ($1::int is null or d.store_id = $1)`,
    [storeId, day],
  );
  const stale = await query<{ hours: number }>(
    `select extract(epoch from (now() - s.created_at)) / 3600 as hours
       from stores st
       left join lateral (select created_at from rate_snapshots r where r.store_id = st.id order by id desc limit 1) s on true
      where st.active and not st.is_test and ($1::int is null or st.id = $1)`,
    [storeId],
  );
  let negative = 0;
  const stores = await query<{ id: number }>(
    "select id from stores where active and not is_test and ($1::int is null or id = $1)",
    [storeId],
  );
  for (const s of stores) {
    const c = await cashBalance(query, s.id);
    if (c < 0) negative += 1;
    const [b] = await query<{ bal: number }>(
      `select coalesce(sum(l.debit - l.credit),0)::float8 as bal from journal_lines l
         join accounts a on a.id = l.account_id join journals j on j.id = l.journal_id
        where a.system_key like 'bank:%' and j.store_id = $1`,
      [s.id],
    );
    if (n(b?.bal) < 0) negative += 1;
  }
  const [police] = await query<{ n: number }>(
    `select count(*)::int as n from police_enquiries where status = 'open' and ($1::int is null or store_id = $1)`,
    [storeId],
  );

  return {
    day, yesterday, storeId,
    sales, marketing, leadsByChannel,
    treasury: { cash, bank, vaultG, transitG, refineryG, unhedgedG, overdueReceivable, unpaidBills, overdueBills },
    hr: {
      checkedIn: n(staff?.checked), activeStaff: n(staff?.active), pendingLeave: n(leave?.n),
      openHandovers: n(handover?.n), meltOutliers: melts.filter((m) => meltOutlier(n(m.estimate), n(m.melt))).length,
      expiringPolice: policeCertsDue(docs, day).length,
    },
    compliance: {
      redFlags: n(flags?.n), expiringScales: n(scales?.n),
      staleRates: stale.filter((r) => n(r.hours) > 24).length,
      negativeBalances: negative, openPolice: n(police?.n),
    },
  };
}
