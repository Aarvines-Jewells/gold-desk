import "server-only";
import { query } from "./db";
import { cashBalance } from "./postings";
import { todayIST } from "./rules";
import {
  calibrationAlert, cashFloatAlert, meltVarianceAlert, negativeBalanceAlert, staleRateAlert, unhedgedAlert, type AlertDraft,
} from "./alerts-rules";
import { floatState } from "./treasury-rules";
import { hedgeCoverPct, unhedgedGrams } from "./hedge-rules";

async function save(storeId: number | null, day: string, alert: AlertDraft) {
  await query(
    `insert into ops_alerts (kind, store_id, severity, title, body, href, day)
     values ($1,$2,$3,$4,$5,$6,$7::date)
     on conflict (kind, store_id, day, title) do update set body = excluded.body, severity = excluded.severity`,
    [alert.kind, storeId, alert.severity, alert.title, alert.body, alert.href, day],
  );
}

export async function refreshAlerts(): Promise<AlertDraft[]> {
  const day = todayIST();
  const stores = await query<{ id: number; name: string; cash_min: number; cash_max: number; is_test: boolean }>(
    "select id, name, cash_min, cash_max, is_test from stores where active",
  );
  const out: AlertDraft[] = [];
  const push = async (storeId: number | null, a: AlertDraft | null) => {
    if (!a) return;
    out.push(a);
    await save(storeId, day, a);
  };

  for (const s of stores.filter((x) => !x.is_test)) {
    const [rate] = await query<{ hours: number }>(
      `select extract(epoch from (now() - created_at)) / 3600 as hours from rate_snapshots where store_id = $1 order by id desc limit 1`,
      [s.id],
    );
    await push(s.id, staleRateAlert(s.name, Number(rate?.hours ?? 999)));

    const devices = await query<{ label: string; valid_until: string | null }>(
      "select label, valid_until::text from devices where store_id = $1 and active and valid_until is not null",
      [s.id],
    );
    for (const d of devices) {
      const days = Math.round((Date.parse(d.valid_until!) - Date.parse(day)) / 86_400_000);
      await push(s.id, calibrationAlert(d.label, days));
    }

    const cash = await cashBalance(query, s.id);
    await push(s.id, cashFloatAlert(s.name, floatState(cash, s.cash_min, s.cash_max), cash));
    await push(s.id, negativeBalanceAlert(s.name, "cash", cash));

    const [bank] = await query<{ bal: number }>(
      `select coalesce(sum(l.debit - l.credit),0)::float8 as bal
         from journal_lines l join accounts a on a.id = l.account_id
         join journals j on j.id = l.journal_id
        where a.system_key like 'bank:%' and j.store_id = $1`,
      [s.id],
    );
    await push(s.id, negativeBalanceAlert(s.name, "bank", Number(bank?.bal ?? 0)));

    const [melt] = await query<{ drop: number }>(
      `select coalesce(avg(case when estimate_total > 0 then (estimate_total - total)::float8 / estimate_total * 100 else 0 end),0)::float8 as drop
         from tickets where store_id = $1 and status = 'signed' and estimate_total is not null
           and (signed_at at time zone 'Asia/Kolkata')::date >= $2::date - 7`,
      [s.id, day],
    );
    await push(s.id, meltVarianceAlert(s.name, Number(melt?.drop ?? 0), 8));
  }

  const [stock] = await query<{ in_hand: number; transit: number; refinery: number }>(
    `select
       (select coalesce(sum(lt.fine),0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id where l.status = 'open') as in_hand,
       (select coalesce(sum(fine_g),0)::float8 from inter_transfers where kind = 'gold' and status in ('dispatched','in_transit')) as transit,
       (select coalesce(sum(lt.fine),0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id where l.status = 'dispatched') as refinery`,
  );
  const [hedge] = await query<{ short_g: number; long_g: number }>(
    `select coalesce(sum(fine_g) filter (where side = 'short' and status = 'open'),0)::float8 as short_g,
            coalesce(sum(fine_g) filter (where side = 'long' and status = 'open'),0)::float8 as long_g
       from hedge_positions`,
  );
  const [tick] = await query<{ rate: number }>("select rate::float8 as rate from bullion_ticks order by id desc limit 1");
  const [snap] = await query<{ rate: number }>("select (config->>'marketRate')::float8 as rate from rate_snapshots order by id desc limit 1");
  const live = Number(tick?.rate ?? snap?.rate ?? 0);
  const unhedged = unhedgedGrams(Number(stock?.in_hand ?? 0), Number(stock?.transit ?? 0), Number(stock?.refinery ?? 0), Number(hedge?.short_g ?? 0), Number(hedge?.long_g ?? 0));
  await push(null, unhedgedAlert(unhedged + Number(hedge?.short_g ?? 0), Number(hedge?.short_g ?? 0), live));
  void hedgeCoverPct;
  return out;
}

export async function listAlerts(storeId: number | null) {
  return query<{ id: number; kind: string; severity: string; title: string; body: string; href: string | null; store_id: number | null }>(
    `select id, kind, severity, title, body, href, store_id from ops_alerts
      where day = $1::date and ($2::int is null or store_id is null or store_id = $2)
      order by case severity when 'alert' then 0 when 'warn' then 1 else 2 end, id desc`,
    [todayIST(), storeId],
  );
}
