import "server-only";
import { query } from "./db";
import { accountSpec, balanceSheet, gstOutput, profitAndLoss, trialBalance, type Line } from "./ledger";
import { todayIST } from "./rules";

const n = (v: unknown) => Number(v ?? 0);

export type Desk = {
  day: string;
  todayGrams: number; monthGrams: number;
  todayPayout: number; monthPayout: number;
  todayMargin: number; monthMargin: number;
  todayMeltLoss: number; monthMeltLoss: number;
  inHand: number; dispatched: number;
  receivable: number; cash: number; bank: number;
  leads: number; won: number;
};

export async function deskNumbers(storeId: number | null): Promise<Desk> {
  const day = todayIST();
  const month = day.slice(0, 8) + "01";
  const [row] = await query<{
    today_g: number; month_g: number; today_pay: number; month_pay: number;
    today_margin: number; month_margin: number; today_melt: number; month_melt: number;
    in_hand: number; dispatched: number; receivable: number; leads: number; won: number;
  }>(
    `with t as (
       select t.id, t.total, t.estimate_total, (t.signed_at at time zone 'Asia/Kolkata')::date as day,
              (select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100), 0)
                 from ticket_items it
                where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end) as fine,
              (select coalesce(sum((it.calc->>'marketValue')::numeric), 0)
                 from ticket_items it
                where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end) as market
         from tickets t
        where t.status = 'signed' and (($1::int is null and coalesce((select is_test from stores where id = t.store_id), false) = false) or t.store_id = $1)
     )
     select
       coalesce(sum(fine) filter (where day = $2::date), 0)::float8 as today_g,
       coalesce(sum(fine) filter (where day >= $3::date), 0)::float8 as month_g,
       coalesce(sum(total) filter (where day = $2::date), 0)::float8 as today_pay,
       coalesce(sum(total) filter (where day >= $3::date), 0)::float8 as month_pay,
       coalesce(sum(market - total) filter (where day = $2::date), 0)::float8 as today_margin,
       coalesce(sum(market - total) filter (where day >= $3::date), 0)::float8 as month_margin,
       coalesce(sum(estimate_total - total) filter (where day = $2::date and estimate_total is not null), 0)::float8 as today_melt,
       coalesce(sum(estimate_total - total) filter (where day >= $3::date and estimate_total is not null), 0)::float8 as month_melt,
       (select coalesce(sum(fine), 0)::float8 from (
          select (select coalesce(sum(lt.fine), 0) from lot_tickets lt where lt.lot_id = l.id) as fine
            from lots l where l.status = 'open' and (($1::int is null and coalesce((select is_test from stores where id = l.store_id), false) = false) or l.store_id = $1)
          union all
          select (select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100), 0)
                    from ticket_items it where it.ticket_id = tk.id and it.stage = case when tk.estimate_at is null then 'quote' else 'melt' end)
            from tickets tk
           where tk.status = 'signed' and (($1::int is null and coalesce((select is_test from stores where id = tk.store_id), false) = false) or tk.store_id = $1)
             and (select coalesce(sum(amount), 0) from payments p where p.ticket_id = tk.id and p.reversed_at is null) >= tk.total
             and not exists (select 1 from lot_tickets lt where lt.ticket_id = tk.id)
       ) x) as in_hand,
       (select coalesce(sum(lt.fine), 0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id
         where l.status = 'dispatched' and (($1::int is null and coalesce((select is_test from stores where id = l.store_id), false) = false) or l.store_id = $1)) as dispatched,
       (select coalesce(sum(coalesce(l.sale_value, 0) + coalesce(l.gst_amount, 0)), 0)::float8 from lots l
         where l.status = 'dispatched' and (($1::int is null and coalesce((select is_test from stores where id = l.store_id), false) = false) or l.store_id = $1)) as receivable,
       (select count(*)::int from leads d where d.created_at::date >= $3::date and (($1::int is null and coalesce((select is_test from stores where id = d.store_id), false) = false) or d.store_id = $1)) as leads,
       (select count(*)::int from leads d where d.status = 'won' and d.created_at::date >= $3::date and (($1::int is null and coalesce((select is_test from stores where id = d.store_id), false) = false) or d.store_id = $1)) as won
      from t`,
    [storeId, day, month],
  );
  const [cash] = await query<{ cash: number; bank: number }>(
    `select
       coalesce(sum(l.debit - l.credit) filter (where a.system_key like 'cash:%'), 0)::float8 as cash,
       coalesce(sum(l.debit - l.credit) filter (where a.system_key like 'bank:%'), 0)::float8 as bank
       from journal_lines l join accounts a on a.id = l.account_id
       join journals j on j.id = l.journal_id
      where (($1::int is null and coalesce((select is_test from stores where id = j.store_id), false) = false) or j.store_id = $1)`,
    [storeId],
  );
  return {
    day,
    todayGrams: n(row?.today_g), monthGrams: n(row?.month_g),
    todayPayout: n(row?.today_pay), monthPayout: n(row?.month_pay),
    todayMargin: n(row?.today_margin), monthMargin: n(row?.month_margin),
    todayMeltLoss: n(row?.today_melt), monthMeltLoss: n(row?.month_melt),
    inHand: n(row?.in_hand), dispatched: n(row?.dispatched), receivable: n(row?.receivable),
    cash: n(cash?.cash), bank: n(cash?.bank),
    leads: n(row?.leads), won: n(row?.won),
  };
}

export async function journalLines(f: { from: string; to: string; storeId: number | null; ticket?: number | null; lot?: number | null; until?: boolean }): Promise<Line[]> {
  const rows = await query<{ system_key: string; name: string; type: Line["type"]; debit: number; credit: number }>(
    `select a.system_key, a.name, a.type, sum(l.debit)::float8 as debit, sum(l.credit)::float8 as credit
       from journal_lines l
       join accounts a on a.id = l.account_id
       join journals j on j.id = l.journal_id
      where (
            ($4::boolean and j.entry_date <= $2::date)
            or (not $4::boolean and j.entry_date between $1::date and $2::date)
          )
        and (($3::int is null and coalesce((select is_test from stores where id = j.store_id), false) = false) or j.store_id = $3)
        and ($5::int is null or j.ref_ticket = $5)
        and ($6::int is null or j.ref_lot = $6)
      group by a.system_key, a.name, a.type`,
    [f.from, f.to, f.storeId, f.until === true, f.ticket ?? null, f.lot ?? null],
  );
  return rows.map((r) => {
    const spec = accountSpec(r.system_key);
    return { ...spec, name: r.name || spec.name, type: r.type, debit: n(r.debit), credit: n(r.credit) };
  });
}

export function booksOf(lines: Line[]) {
  const tb = trialBalance(lines);
  return { tb, pnl: profitAndLoss(lines), bs: balanceSheet(lines), gst: gstOutput(lines) };
}

export async function bookEntries(from: string, to: string, storeId: number | null) {
  return query<{ id: number; entry_date: string; memo: string; source: string; name: string; debit: number; credit: number }>(
    `select j.id, j.entry_date::text, j.memo, j.source, a.name, l.debit::float8 as debit, l.credit::float8 as credit
       from journals j join journal_lines l on l.journal_id = j.id join accounts a on a.id = l.account_id
      where j.entry_date between $1::date and $2::date
        and (($3::int is null and coalesce((select is_test from stores where id = j.store_id), false) = false) or j.store_id = $3)
      order by j.entry_date, j.id, l.id`,
    [from, to, storeId],
  );
}
