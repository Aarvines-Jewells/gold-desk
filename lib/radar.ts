import "server-only";
import { query } from "./db";
import { cashBalance } from "./postings";
import { todayIST } from "./rules";

export type RadarRow = {
  id: number; name: string; code: string;
  cash: number; bank: number; vault_g: number; transit_g: number; refinery_g: number;
  overdue: number; margin_g_day: number; margin_g_month: number; velocity: number;
  pnl: number;
};

export async function radarRows(): Promise<RadarRow[]> {
  const day = todayIST();
  const month = day.slice(0, 8) + "01";
  const stores = await query<{ id: number; name: string; code: string }>(
    "select id, name, code from stores where active and not is_test order by name",
  );
  const rows: RadarRow[] = [];
  for (const s of stores) {
    const cash = await cashBalance(query, s.id);
    const [bank] = await query<{ bal: number }>(
      `select coalesce(sum(l.debit - l.credit),0)::float8 as bal from journal_lines l
         join accounts a on a.id = l.account_id join journals j on j.id = l.journal_id
        where a.system_key like 'bank:%' and (j.store_id = $1 or j.store_id is null)`,
      [s.id],
    );
    const [g] = await query<{ vault: number; transit: number; refinery: number; overdue: number; day_m: number; month_m: number; day_g: number; month_g: number; bought: number }>(
      `select
         (select coalesce(sum(lt.fine),0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id where l.store_id = $1 and l.status = 'open') as vault,
         (select coalesce(sum(fine_g),0)::float8 from inter_transfers where kind = 'gold' and from_store = $1 and status in ('dispatched','in_transit')) as transit,
         (select coalesce(sum(lt.fine),0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id where l.store_id = $1 and l.status = 'dispatched') as refinery,
         (select coalesce(sum(coalesce(sale_value,0) + coalesce(gst_amount,0)),0)::float8 from lots
           where store_id = $1 and status = 'dispatched' and dispatch_date < $2::date - 14) as overdue,
         (select coalesce(sum((it.calc->>'marketValue')::numeric - t.total),0)::float8 from tickets t
            join ticket_items it on it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
           where t.store_id = $1 and t.status = 'signed' and (t.signed_at at time zone 'Asia/Kolkata')::date = $2::date) as day_m,
         (select coalesce(sum((it.calc->>'marketValue')::numeric - t.total),0)::float8 from tickets t
            join ticket_items it on it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
           where t.store_id = $1 and t.status = 'signed' and (t.signed_at at time zone 'Asia/Kolkata')::date >= $3::date) as month_m,
         (select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100),0)::float8 from tickets t
            join ticket_items it on it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
           where t.store_id = $1 and t.status = 'signed' and (t.signed_at at time zone 'Asia/Kolkata')::date = $2::date) as day_g,
         (select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100),0)::float8 from tickets t
            join ticket_items it on it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
           where t.store_id = $1 and t.status = 'signed' and (t.signed_at at time zone 'Asia/Kolkata')::date >= $3::date) as month_g,
         (select coalesce(sum(total),0)::float8 from tickets where store_id = $1 and status = 'signed'
            and (signed_at at time zone 'Asia/Kolkata')::date >= $3::date) as bought`,
      [s.id, day, month],
    );
    const [pnl] = await query<{ profit: number }>(
      `select coalesce(sum(case when a.type = 'income' then l.credit - l.debit when a.type = 'expense' then l.credit - l.debit else 0 end),0)::float8 as profit
         from journal_lines l join accounts a on a.id = l.account_id join journals j on j.id = l.journal_id
        where j.store_id = $1 and j.entry_date >= $2::date`,
      [s.id, month],
    );
    const vault = Number(g?.vault ?? 0);
    rows.push({
      id: s.id, name: s.name, code: s.code,
      cash, bank: Number(bank?.bal ?? 0),
      vault_g: vault, transit_g: Number(g?.transit ?? 0), refinery_g: Number(g?.refinery ?? 0),
      overdue: Number(g?.overdue ?? 0),
      margin_g_day: Number(g?.day_g) > 0 ? Number(g?.day_m) / Number(g?.day_g) : 0,
      margin_g_month: Number(g?.month_g) > 0 ? Number(g?.month_m) / Number(g?.month_g) : 0,
      velocity: cash + vault > 0 ? Number(g?.bought ?? 0) / Math.max(1, cash) : 0,
      pnl: Number(pnl?.profit ?? 0),
    });
  }
  return rows;
}
