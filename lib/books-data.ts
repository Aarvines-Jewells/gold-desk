import "server-only";
import { allocate, type TicketPnl } from "./books";
import { custodyWait } from "./compliance-rules";
import { getCompliance } from "./data";
import { query, type Query } from "./db";
import { todayIST } from "./rules";
import { custodyRisk } from "./watch";

const FINE = `(select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100), 0)::float8
                 from ticket_items it
                where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end)`;
const PAID = `(select coalesce(sum(p.amount), 0)::int from payments p where p.ticket_id = t.id and p.reversed_at is null)`;

export type StockTicket = { id: number; number: string; customer_name: string; signed_at: Date; total: number; fine: number; store_id: number | null };

type LotCandidate = StockTicket & {
  phone: string; address: string | null; flags: string[] | null;
  lot_hold_until: string | null; hold_override_by: number | null; melted: boolean;
  legal_name: string | null; dob: string | null; kyc_address: string | null;
  id_number: string | null; id_type: string | null; aadhaar_last4: string | null;
};

/**
 * Paid tickets whose gold is not in any lot yet. A stored wait date only applies to a flagged ticket,
 * or to every ticket when the owner has switched that on. Unflagged gold bought under the old wait is included.
 */
export async function ticketsForLot(q: Query = query, storeId: number | null = null): Promise<StockTicket[]> {
  const rows = await q<LotCandidate>(
    `select t.id, t.number, t.customer_name, t.phone, t.address, t.signed_at, t.total, t.store_id, t.flags,
            t.lot_hold_until::text, t.hold_override_by,
            exists (select 1 from ticket_items it where it.ticket_id = t.id and it.stage = 'melt') as melted,
            k.legal_name, to_char(k.dob, 'YYYY-MM-DD') as dob, k.address as kyc_address, k.id_number, k.id_type, k.aadhaar_last4,
            ${FINE} as fine
       from tickets t
       left join ticket_kyc k on k.ticket_id = t.id
      where t.status = 'signed' and ${PAID} >= t.total
        and t.seized_at is null and coalesce(t.legal_hold, false) = false
        and ($1::int is null or t.store_id = $1)
        and not exists (select 1 from lot_tickets lt where lt.ticket_id = t.id)
      order by t.signed_at`,
    [storeId],
  );
  const [policy, brandRow] = await Promise.all([
    getCompliance(q),
    q<{ value: { cashLimit?: number } }>("select value from settings where key = 'brand'"),
  ]);
  const cashCap = brandRow[0]?.value?.cashLimit ?? 10000;
  const today = todayIST();
  const open: StockTicket[] = [];
  for (const row of rows) {
    const kyc = row.legal_name && row.dob && row.kyc_address && row.id_number && row.id_type
      ? { legal_name: row.legal_name, dob: row.dob, address: row.kyc_address, id_number: row.id_number, id_type: row.id_type, aadhaar_last4: row.aadhaar_last4 }
      : null;
    const risk = await custodyRisk(q, { ...row, flags: row.flags ?? [] }, kyc, [], policy, cashCap);
    const wait = custodyWait({
      today, until: row.lot_hold_until, holdAll: policy.holdAll, flagged: risk.flagged,
      overridden: row.hold_override_by != null, alreadyMelted: row.melted,
    });
    if (!wait.blockLot) open.push(row);
  }
  return open;
}

export type Stock = { unpaid: number; loose: number; open: number; dispatched: number; settled: number };

/** Pure gold in grams at each stage between the counter and the refiner's payment. */
export async function stockSummary(storeId: number | null = null): Promise<Stock> {
  const [row] = await query<Stock>(
    `with tk as (
       select t.id, ${FINE} as fine, ${PAID} >= t.total as paid, l.status as lot
         from tickets t
         left join lot_tickets lt on lt.ticket_id = t.id
         left join lots l on l.id = lt.lot_id
        where t.status = 'signed' and t.seized_at is null and ($1::int is null or t.store_id = $1))
     select coalesce(sum(fine) filter (where lot is null and not paid), 0)::float8 as unpaid,
            coalesce(sum(fine) filter (where lot is null and paid), 0)::float8 as loose,
            coalesce(sum(fine) filter (where lot = 'open'), 0)::float8 as open,
            coalesce(sum(fine) filter (where lot = 'dispatched'), 0)::float8 as dispatched,
            coalesce(sum(fine) filter (where lot = 'settled'), 0)::float8 as settled
       from tk`,
    [storeId],
  );
  return row;
}

export type Lot = {
  id: number; number: string; status: "open" | "dispatched" | "settled"; store_id: number | null;
  dispatch_to: string | null; refiner_gstin: string | null; dispatch_date: string | null;
  credited_fine: number | null; sale_value: number | null; gst_amount: number | null;
  charges: number; other_costs: number; payment_date: string | null;
  created_at: Date; created_by_name: string;
  tickets: number; fine: number; payout: number;
};

const LOT_COLS = `l.id, l.number, l.status, l.store_id, l.dispatch_to, l.refiner_gstin, l.dispatch_date::text, l.credited_fine::float8,
  l.sale_value::float8, l.gst_amount::float8, l.charges::float8, l.other_costs::float8, l.payment_date::text, l.created_at,
  u.name as created_by_name,
  (select count(*)::int from lot_tickets lt where lt.lot_id = l.id) as tickets,
  (select coalesce(sum(lt.fine), 0)::float8 from lot_tickets lt where lt.lot_id = l.id) as fine,
  (select coalesce(sum(lt.payout), 0)::int from lot_tickets lt where lt.lot_id = l.id) as payout`;

export const listLots = (storeId?: number | null) =>
  query<Lot>(
    `select ${LOT_COLS} from lots l join users u on u.id = l.created_by
      where ($1::int is null or l.store_id = $1) order by l.id desc`,
    [storeId ?? null],
  );

export async function getLot(id: number, q: Query = query): Promise<Lot | null> {
  const [lot] = await q<Lot>(`select ${LOT_COLS} from lots l join users u on u.id = l.created_by where l.id = $1`, [id]);
  return lot ?? null;
}

export type LotTicket = { ticket_id: number; number: string; customer_name: string; fine: number; payout: number };

export const lotTickets = (lotId: number, q: Query = query) =>
  q<LotTicket>(
    `select lt.ticket_id, t.number, t.customer_name, lt.fine::float8, lt.payout
       from lot_tickets lt join tickets t on t.id = lt.ticket_id where lt.lot_id = $1 order by lt.ticket_id`, [lotId]);

/** Realised profit per ticket of a settled lot. Empty until the refiner has paid. */
export function lotPnl(lot: Lot, tickets: LotTicket[]): TicketPnl[] {
  if (lot.status !== "settled" || lot.sale_value === null) return [];
  return allocate(
    { saleValue: lot.sale_value, charges: lot.charges, otherCosts: lot.other_costs },
    tickets.map((t) => ({ ticketId: t.ticket_id, fine: t.fine, payout: t.payout })),
  );
}

/** The lot a ticket's gold went into, with that ticket's realised profit once the lot is settled. */
export async function lotOfTicket(ticketId: number): Promise<{ lot: Lot; pnl: TicketPnl | null } | null> {
  const [row] = await query<{ lot_id: number }>("select lot_id from lot_tickets where ticket_id = $1", [ticketId]);
  if (!row) return null;
  const lot = await getLot(row.lot_id);
  if (!lot) return null;
  const pnl = lotPnl(lot, await lotTickets(lot.id)).find((p) => p.ticketId === ticketId) ?? null;
  return { lot, pnl };
}

export type Invoice = {
  id: number; number: string; type: "bullion_sale" | "exchange"; lot_id: number | null; ticket_id: number | null;
  buyer_name: string; buyer_gstin: string | null; buyer_address: string | null; description: string; hsn: string;
  weight: number | null; gst_rate: number; taxable: number; cgst: number; sgst: number; igst: number; total: number;
  old_gold_credit: number; payable: number; payment_id: number | null;
  seller: { name: string; legalName: string; address: string; phone: string; gstin: string; pan: string };
  status: "issued" | "cancelled"; cancel_reason: string | null; cancelled_at: Date | null;
  created_at: Date; created_by_name: string; ref: string | null;
};

const INV_COLS = `i.id, i.number, i.type, i.lot_id, i.ticket_id, i.buyer_name, i.buyer_gstin, i.buyer_address, i.description, i.hsn,
  i.weight::float8, i.gst_rate::float8, i.taxable::float8, i.cgst::float8, i.sgst::float8, i.igst::float8, i.total::float8,
  i.old_gold_credit, i.payable::float8, i.payment_id, i.seller, i.status, i.cancel_reason, i.cancelled_at, i.created_at,
  u.name as created_by_name, coalesce(l.number, t.number) as ref`;
const INV_FROM = `from invoices i join users u on u.id = i.created_by left join lots l on l.id = i.lot_id left join tickets t on t.id = i.ticket_id`;

export const listInvoices = (from?: string, to?: string) =>
  from && to
    ? query<Invoice>(`select ${INV_COLS} ${INV_FROM} where (i.created_at at time zone 'Asia/Kolkata')::date between $1::date and $2::date order by i.id desc`, [from, to])
    : query<Invoice>(`select ${INV_COLS} ${INV_FROM} order by i.id desc limit 200`);

export async function getInvoice(id: number): Promise<Invoice | null> {
  const [inv] = await query<Invoice>(`select ${INV_COLS} ${INV_FROM} where i.id = $1`, [id]);
  return inv ?? null;
}

export const invoicesFor = (where: { lotId?: number; ticketId?: number }) =>
  query<Invoice>(`select ${INV_COLS} ${INV_FROM} where ${where.lotId ? "i.lot_id" : "i.ticket_id"} = $1 order by i.id`, [where.lotId ?? where.ticketId]);

export type Dispute = {
  id: number; ticket_id: number; type: "refused_after_melt" | "disputed_result"; reason: string;
  sample_id: string | null; sample_until: string | null; reassay_centre: string | null; reassay_requested_on: string | null;
  reassay_purity: number | null; cost_bearer: "customer" | "shop" | "split" | null;
  resolution: "returned" | "renegotiated" | "upheld" | null; resolution_note: string | null; return_signature: string | null;
  opened_at: Date; opened_by_name: string; resolved_at: Date | null; resolved_by_name: string | null;
  /** Melting charge taken when the gold was handed back, in rupees. */
  fee_charged: number; fee_mode: string | null;
};

export const getDisputes = (ticketId: number, q: Query = query) =>
  q<Dispute>(
    `select d.id, d.ticket_id, d.type, d.reason, d.sample_id, d.sample_until::text, d.reassay_centre, d.reassay_requested_on::text,
            d.reassay_purity::float8, d.cost_bearer, d.resolution, d.resolution_note, d.return_signature, d.fee_charged, d.fee_mode,
            d.opened_at, o.name as opened_by_name, d.resolved_at, r.name as resolved_by_name
       from disputes d join users o on o.id = d.opened_by left join users r on r.id = d.resolved_by
      where d.ticket_id = $1 order by d.id`, [ticketId]);

export const hasOpenDispute = async (ticketId: number, q: Query = query) =>
  (await q("select 1 from disputes where ticket_id = $1 and resolution is null", [ticketId])).length > 0;

export type Str = { id: number; ticket_number: string | null; note: string; decision: "watch" | "reported" | "cleared"; created_at: Date; user_name: string };
export const listStr = () =>
  query<Str>("select s.id, s.ticket_number, s.note, s.decision, s.created_at, u.name as user_name from str_log s join users u on u.id = s.user_id order by s.id desc limit 200");
