import "server-only";
import { query } from "./db";

export type Filters = { from: string; to: string; source: string; staff: number | null; storeId?: number | null };

export type TicketRow = {
  id: number; number: string; signed_at: Date; day: string; source: string; staff: string; customer: string;
  total: number; fine: number; market: number; cash: number; upi: number; bank: number; exchange: number;
  lot_number: string | null; lot_status: string | null; realised: number | null;
};

const STAGE = "it.stage = case when t.estimate_at is null then 'quote' else 'melt' end";
const pay = (modes: string) =>
  "(select coalesce(sum(p.amount), 0)::int from payments p where p.ticket_id = t.id and p.reversed_at is null and p.mode in (" + modes + "))";
const range = (col: string) => "(" + col + " at time zone 'Asia/Kolkata')::date between $1::date and $2::date";

function extra(f: Filters) {
  let sql = "";
  const params: unknown[] = [f.from, f.to];
  if (f.source) { params.push(f.source); sql += " and t.source = $" + params.length; }
  if (f.staff) { params.push(f.staff); sql += " and t.created_by = $" + params.length; }
  if (f.storeId) { params.push(f.storeId); sql += " and t.store_id = $" + params.length; }
  return { sql, params };
}

/** One row per signed purchase in the date range. Every summary is added up from these rows, so they always agree. */
export async function ticketRows(f: Filters): Promise<TicketRow[]> {
  const x = extra(f);
  return query<TicketRow>(
    `select t.id, t.number, t.signed_at, to_char(t.signed_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, t.source, u.name as staff,
            coalesce(k.legal_name, t.customer_name) as customer, t.total,
            (select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100), 0)::float8 from ticket_items it where it.ticket_id = t.id and ` + STAGE + `) as fine,
            (select coalesce(sum((it.calc->>'marketValue')::float8), 0)::float8 from ticket_items it where it.ticket_id = t.id and ` + STAGE + `) as market,
            ` + pay("'cash'") + ` as cash, ` + pay("'upi'") + ` as upi, ` + pay("'imps','neft','rtgs'") + ` as bank, ` + pay("'exchange'") + ` as exchange,
            l.number as lot_number, l.status as lot_status,
            case when l.status = 'settled' then
              round(((l.sale_value - l.charges - l.other_costs) * lt.fine / (select sum(o.fine) from lot_tickets o where o.lot_id = l.id) - lt.payout)::numeric, 2)::float8
            end as realised
       from tickets t
       join users u on u.id = t.created_by
       left join ticket_kyc k on k.ticket_id = t.id
       left join lot_tickets lt on lt.ticket_id = t.id
       left join lots l on l.id = lt.lot_id
      where t.status = 'signed' and ` + range("t.signed_at") + x.sql + `
      order by t.signed_at`, x.params);
}

export type Summary = {
  key: string; tickets: number; fine: number; payout: number; cash: number; upi: number; bank: number; exchange: number; unpaid: number;
  margin: number; realised: number; settled: number;
};

/** Adds ticket rows up by day, month or source. */
export function summarise(rows: TicketRow[], by: (r: TicketRow) => string): Summary[] {
  const out = new Map<string, Summary>();
  for (const r of rows) {
    const key = by(r);
    const s = out.get(key) ?? { key, tickets: 0, fine: 0, payout: 0, cash: 0, upi: 0, bank: 0, exchange: 0, unpaid: 0, margin: 0, realised: 0, settled: 0 };
    s.tickets += 1; s.fine += r.fine; s.payout += r.total; s.cash += r.cash; s.upi += r.upi; s.bank += r.bank; s.exchange += r.exchange;
    s.unpaid += r.total - r.cash - r.upi - r.bank - r.exchange;
    s.margin += r.market - r.total;
    if (r.realised !== null) { s.realised += r.realised; s.settled += 1; }
    out.set(key, s);
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export type Closed = { id: number; number: string; status: "void" | "declined"; created_at: Date; customer_name: string; staff: string; total: number | null; why: string | null };

/** Tickets that ended without a purchase. They are left out of every total. */
export async function closedTickets(f: Filters): Promise<Closed[]> {
  const x = extra(f);
  return query<Closed>(
    `select t.id, t.number, t.status, t.created_at, t.customer_name, u.name as staff, t.total,
            (select e.detail from ticket_events e where e.ticket_id = t.id and (e.action ilike '%void%' or e.action ilike '%declined%') order by e.id desc limit 1) as why
       from tickets t join users u on u.id = t.created_by
      where t.status in ('void','declined') and ` + range("t.created_at") + x.sql + `
      order by t.created_at`, x.params);
}

export type PayRow = {
  id: number; day: string; paid_at: Date; number: string; ticket_id: number; customer: string; mode: string; amount: number;
  utr: string | null; holder_name: string | null; name_matched: boolean; exception_reason: string | null; paid_by: string;
};

/** Every payment that still stands, for checking against the bank statement and for the cash register. */
export async function paymentRows(f: Filters): Promise<PayRow[]> {
  const x = extra(f);
  return query<PayRow>(
    `select p.id, to_char(p.paid_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, p.paid_at, t.number, t.id as ticket_id,
            coalesce(k.legal_name, t.customer_name) as customer, p.mode, p.amount, p.utr, p.holder_name, p.name_matched, p.exception_reason, u.name as paid_by
       from payments p join tickets t on t.id = p.ticket_id join users u on u.id = p.paid_by
       left join ticket_kyc k on k.ticket_id = t.id
      where p.reversed_at is null and ` + range("p.paid_at") + x.sql + `
      order by p.paid_at`, x.params);
}

export type Watch = { id: number; number: string; at: Date; customer_name: string; kind: string; detail: string };

/** Tickets someone had to make a judgement call on: red flags, melt losses approved, disputes. */
export async function watchList(f: Filters): Promise<Watch[]> {
  const x = extra(f);
  return query<Watch>(
    `select * from (
       select t.id, t.number, t.created_at as at, t.customer_name, 'Red flags' as kind,
              coalesce(t.flag_note, '') || case when t.flags_reviewed_by is null then ' (not reviewed yet)' else ' Reviewed: ' || coalesce(t.flags_review_note, '') end as detail
         from tickets t where jsonb_array_length(t.flags) > 0 and ` + range("t.created_at") + x.sql + `
       union all
       select t.id, t.number, t.created_at, t.customer_name, 'Melt loss approved', coalesce(t.variance_note, '')
         from tickets t where t.variance_approved_by is not null and ` + range("t.created_at") + x.sql + `
       union all
       select t.id, t.number, d.opened_at, t.customer_name,
              case when d.resolution is null then 'Dispute open ' || greatest(0, (now()::date - d.opened_at::date))::text || ' days' else 'Dispute closed: ' || d.resolution end,
              d.reason
         from disputes d join tickets t on t.id = d.ticket_id where ` + range("d.opened_at") + x.sql + `
     ) w order by at`, x.params);
}

export const staffList = () => query<{ id: number; name: string }>("select id, name from users order by name");
