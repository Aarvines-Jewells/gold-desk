import "server-only";
import { query, type Query } from "./db";
import { viewStoreId } from "./scope";
import { identityMatch, nameScore, nameTokens, type ComplianceSettings, DEFAULT_COMPLIANCE } from "./compliance-rules";
import { phoneKey, type CustodyType, type ExtraTests, type IdType, type PayMode } from "./rules";
import type { ItemQuote, RateConfig } from "./pricing";
import type { User } from "./auth";

export type Snapshot = { id: number; config: RateConfig; created_at: Date; created_by_name: string };

export async function latestSnapshot(storeId?: number | null): Promise<Snapshot | null> {
  const [row] = await query<Snapshot>(
    `select s.id, s.config, s.created_at, u.name as created_by_name
       from rate_snapshots s join users u on u.id = s.created_by
      ${storeId ? "where s.store_id = $1" : ""}
      order by s.id desc limit 1`,
    storeId ? [storeId] : [],
  );
  return row ?? null;
}

export async function snapshotById(id: number): Promise<Snapshot | null> {
  const [row] = await query<Snapshot>(
    `select s.id, s.config, s.created_at, u.name as created_by_name
       from rate_snapshots s join users u on u.id = s.created_by where s.id = $1`,
    [id],
  );
  return row ?? null;
}

export type Brand = {
  brandName: string; legalName: string; address: string; phone: string; gstin: string; pan: string;
  /** Most cash one customer may be paid in a day, across all their tickets. */
  cashLimit: number;
  /** Above this payout the customer's ID must be a PAN or a Form 97 declaration (Form 60 before April 2026). */
  panGate: number;
  /** Total cash to one customer at which the anti-money-laundering flag is raised. */
  pmlaCash: number;
  /** A fall in pure gold from estimate to melt above this percentage needs approval. */
  varianceLimit: number;
  /** Most two weighings of one item may differ, in grams. */
  weighSpread: number;
  /** XRF readings on one item further apart than this, in percentage points, are flagged. */
  readingSpread: number;
  /** GST charged on sale invoices, in percent. */
  gstRate: number;
  hsnBullion: string;
  hsnJewellery: string;
  /** Start of every invoice number, before the financial year and the running number. */
  invoicePrefix: string;
  /** The owner has ticked that their CA confirmed the GST treatment. Invoices cannot be issued before that. */
  gstConfirmed: boolean;
  /** Hours a customer may hold today's rates on a draft ticket. 0 switches rate holds off. */
  holdHours: number;
  /** An item quoted at or above this many rupees needs a density or cut test. 0 switches the rule off. */
  extraTestValue: number;
  /** Rupees charged when the customer refuses the final payout after melting. 0: no charge. */
  meltFee: number;
};
export const DEFAULT_BRAND: Brand = {
  brandName: "Gold Desk",
  legalName: "Aarvines Jewells Pvt Ltd",
  address: "",
  phone: "",
  gstin: "",
  pan: "",
  cashLimit: 10000,
  panGate: 200000,
  pmlaCash: 1000000,
  varianceLimit: 5,
  weighSpread: 0.02,
  readingSpread: 1,
  gstRate: 3,
  hsnBullion: "7108",
  hsnJewellery: "7113",
  invoicePrefix: "GD",
  gstConfirmed: false,
  holdHours: 0,
  extraTestValue: 0,
  meltFee: 0,
};

export async function getBrand(): Promise<Brand> {
  const [row] = await query<{ value: Partial<Brand> }>("select value from settings where key = 'brand'");
  return { ...DEFAULT_BRAND, ...(row?.value ?? {}) };
}

export async function getCompliance(q: Query = query): Promise<ComplianceSettings> {
  const [row] = await q<{ value: Partial<ComplianceSettings> }>("select value from settings where key = 'compliance'");
  return { ...DEFAULT_COMPLIANCE, ...(row?.value ?? {}) };
}

export type Ticket = {
  id: number;
  number: string;
  status: "draft" | "melting" | "signed" | "declined" | "void";
  customer_name: string;
  phone: string;
  source: string;
  visit_type: "shop" | "doorstep";
  address: string | null;
  snapshot_id: number | null;
  total: number | null;
  /** Set once the customer has accepted an estimate and agreed to melting. */
  estimate_total: number | null;
  estimate_signature: string | null;
  estimate_at: Date | null;
  signature: string | null;
  signed_at: Date | null;
  verify_code: string | null;
  created_by: number;
  created_by_name: string;
  created_at: Date;
  flags: string[];
  flag_note: string | null;
  flags_reviewed_by: number | null;
  flags_review_note: string | null;
  variance_approved_by: number | null;
  variance_note: string | null;
  visit_started_at: Date | null;
  visit_lat: number | null;
  visit_lng: number | null;
  visit_accuracy: number | null;
  /** Why no location was recorded at the start of a doorstep visit. */
  visit_no_location: string | null;
  visit_selfie: number | null;
  hold_snapshot_id: number | null;
  hold_until: Date | null;
  /** Number of the purchase voucher, given when the customer signs. Runs in its own series per financial year. */
  voucher_no: string | null;
  /** Melting charge agreed with the estimate, in rupees. */
  melt_fee: number | null;
  bill_file: number | null;
  gold_source: string | null;
  gold_source_note: string | null;
  cctv_camera: string | null;
  cctv_at: Date | null;
  cctv_nvr: string | null;
  cctv_clip: string | null;
  cctv_from: Date | null;
  cctv_to: Date | null;
  melt_hold_until: Date | null;
  lot_hold_until: string | null;
  hold_override_by: number | null;
  hold_override_reason: string | null;
  legal_hold: boolean;
  seized_at: Date | null;
  left_at: Date | null;
  left_reason: string | null;
  velocity_note: string | null;
  velocity_reviewed_by: number | null;
  velocity_review_note: string | null;
  store_id: number | null;
  pincode: string;
  sell_reason: string;
  marketing_consent: boolean;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  /** Rupees paid so far, not counting reversed payments. Only set by the list and single-ticket queries. */
  paid: number;
};

export type Item = {
  id: number;
  ticket_id: number;
  description: string;
  gross_weight: number;
  deduct_weight: number;
  net_weight: number;
  purity: number;
  purity_source: "xrf" | "hallmark" | "touchstone";
  calc: ItemQuote | null;
  payout: number | null;
  /** "quote": weighed and tested at the counter. "melt": a bar that came out of the melt. */
  stage: "quote" | "melt";
  weigh_2: number | null;
  /** Every purity reading taken; `purity` is their average. */
  readings: number[] | null;
  photo_file: number | null;
  scale_label: string | null;
  xrf_label: string | null;
  extra_tests: ExtraTests | null;
  huid: string | null;
};

/** The rates a draft ticket is quoted on: the held rates while a hold runs, otherwise today's. */
export const holdActive = (t: Pick<Ticket, "hold_snapshot_id" | "hold_until">) =>
  t.hold_snapshot_id !== null && t.hold_until !== null && new Date(t.hold_until).getTime() > Date.now();

export async function draftSnapshot(t: Pick<Ticket, "hold_snapshot_id" | "hold_until" | "store_id">): Promise<Snapshot | null> {
  if (holdActive(t)) return snapshotById(t.hold_snapshot_id!);
  return latestSnapshot(t.store_id);
}

const TICKET_COLS = `t.*, u.name as created_by_name,
  (select coalesce(sum(p.amount), 0)::int from payments p where p.ticket_id = t.id and p.reversed_at is null) as paid,
  (select v.number from vouchers v where v.ticket_id = t.id) as voucher_no`;

/** Field executives see only their own tickets. Multi-store roles see mapped stores. Everyone else is held to their store. */
function scope(user: User, n: number) {
  if (user.role === "owner") return { sql: "", params: [] as unknown[] };
  const store = ` and (t.store_id = (select store_id from users where id = $${n})
    or t.store_id in (select store_id from user_stores where user_id = $${n}))`;
  return user.role === "field"
    ? { sql: ` and t.created_by = $${n}${store}`, params: [user.id] }
    : { sql: store, params: [user.id] };
}

export async function listTickets(user: User, search = ""): Promise<Ticket[]> {
  const s = scope(user, 1);
  const params: unknown[] = [...s.params];
  let where = "";
  const storeId = await viewStoreId(user);
  if (storeId) {
    params.push(storeId);
    where += ` and t.store_id = $${params.length}`;
  } else {
    where += " and coalesce((select is_test from stores where id = t.store_id), false) = false";
  }
  const term = search.trim().slice(0, 60);
  if (term) {
    params.push("%" + term.replace(/[\\%_]/g, "\\$&") + "%");
    const n = params.length;
    where += ` and (t.number ilike $${n} or t.customer_name ilike $${n} or t.phone ilike $${n})`;
  }
  return query<Ticket>(
    `select ${TICKET_COLS} from tickets t join users u on u.id = t.created_by
      where true${s.sql}${where} order by t.id desc limit 200`,
    params,
  );
}

export async function getTicket(user: User, id: number): Promise<Ticket | null> {
  const s = scope(user, 2);
  const [row] = await query<Ticket>(
    `select ${TICKET_COLS} from tickets t join users u on u.id = t.created_by where t.id = $1${s.sql}`,
    [id, ...s.params],
  );
  return row ?? null;
}

export async function getItems(ticketId: number): Promise<Item[]> {
  return query<Item>(
    `select id, ticket_id, description, gross_weight::float8 as gross_weight,
            deduct_weight::float8 as deduct_weight,
            (gross_weight - deduct_weight)::float8 as net_weight,
            purity::float8 as purity, purity_source, calc, payout, stage,
            weigh_2::float8 as weigh_2, readings, photo_file, extra_tests, huid,
            (select label from devices d where d.id = scale_id) as scale_label,
            (select label from devices d where d.id = xrf_id) as xrf_label
       from ticket_items where ticket_id = $1 order by id`,
    [ticketId],
  );
}

/** How many other tickets carry this phone number. Voided tickets do not count. */
export async function otherTicketsForPhone(ticket: Ticket): Promise<number> {
  const [row] = await query<{ n: number }>(
    "select count(*)::int as n from tickets where phone = $1 and id <> $2 and status <> 'void'",
    [ticket.phone, ticket.id],
  );
  return row?.n ?? 0;
}

export type TicketEvent = { id: number; action: string; detail: string; created_at: Date; user_name: string | null };

export async function getEvents(ticketId: number): Promise<TicketEvent[]> {
  return query<TicketEvent>(
    `select e.id, e.action, e.detail, e.created_at, u.name as user_name
       from ticket_events e left join users u on u.id = e.user_id
      where e.ticket_id = $1 order by e.id`,
    [ticketId],
  );
}

// ---------- KYC ----------

export type Kyc = {
  ticket_id: number;
  legal_name: string;
  dob: string;
  address: string;
  id_type: IdType;
  id_number: string;
  aadhaar_last4: string | null;
  aadhaar_consent: boolean;
  data_consent: boolean;
  id_file: number | null;
  photo_file: number | null;
  form97_file: number | null;
  verified_by: number | null;
  verified_by_name: string | null;
  verified_at: Date | null;
  pan_status: string;
  pan_name: string;
  pan_provider: string;
};

const KYC_COLS = `k.ticket_id, k.legal_name, to_char(k.dob, 'YYYY-MM-DD') as dob, k.address, k.id_type, k.id_number,
  k.aadhaar_last4, k.aadhaar_consent, k.data_consent, k.id_file, k.photo_file, k.form97_file, k.verified_by, k.verified_at,
  v.name as verified_by_name, coalesce(k.pan_status, '') as pan_status, coalesce(k.pan_name, '') as pan_name, coalesce(k.pan_provider, '') as pan_provider`;

export async function getKyc(ticketId: number): Promise<Kyc | null> {
  const [row] = await query<Kyc>(
    `select ${KYC_COLS} from ticket_kyc k left join users v on v.id = k.verified_by where k.ticket_id = $1`,
    [ticketId],
  );
  return row ?? null;
}

/** The newest complete KYC from another ticket with the same phone: a returning customer's saved record. */
export async function earlierKyc(ticket: Ticket): Promise<(Kyc & { number: string }) | null> {
  const [row] = await query<Kyc & { number: string }>(
    `select ${KYC_COLS}, t.number from ticket_kyc k join tickets t on t.id = k.ticket_id
       left join users v on v.id = k.verified_by
      where right(regexp_replace(t.phone, '[^0-9]', '', 'g'), 10) = $1 and t.id <> $2 and t.status <> 'void'
        and k.verified_by is not null and k.id_file is not null and k.photo_file is not null
      order by k.updated_at desc limit 1`,
    [phoneKey(ticket.phone), ticket.id],
  );
  return row ?? null;
}

// ---------- payments ----------

export type Payment = {
  id: number;
  ticket_id: number;
  mode: PayMode;
  amount: number;
  holder_name: string | null;
  account_no: string | null;
  ifsc: string | null;
  upi_id: string | null;
  utr: string | null;
  name_matched: boolean;
  exception_reason: string | null;
  paid_by_name: string;
  paid_at: Date;
  reversed_at: Date | null;
  reverse_reason: string | null;
  penny_status: string;
  payout_provider: string;
};

export async function getPayments(ticketId: number): Promise<Payment[]> {
  return query<Payment>(
    `select p.id, p.ticket_id, p.mode, p.amount, p.holder_name, p.account_no, p.ifsc, p.upi_id, p.utr, p.name_matched,
            p.exception_reason, u.name as paid_by_name, p.paid_at, p.reversed_at, p.reverse_reason,
            coalesce(p.penny_status, '') as penny_status, coalesce(p.payout_provider, '') as payout_provider
       from payments p join users u on u.id = p.paid_by where p.ticket_id = $1 order by p.id`,
    [ticketId],
  );
}

/**
 * Cash already paid to this customer, matched by phone or by ID number across all tickets:
 * today (India time) for the daily limit, and in total for the money-laundering flag.
 */
export async function cashPaid(q: Query, phone: string, idNumber: string | null): Promise<{ today: number; total: number }> {
  const [row] = await q<{ today: number; total: number }>(
    `select coalesce(sum(amount) filter (where (paid_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date), 0)::int as today,
            coalesce(sum(amount), 0)::int as total
       from payments
      where mode = 'cash' and reversed_at is null and (phone_key = $1 or ($2::text is not null and id_key = $2))`,
    [phoneKey(phone), idNumber],
  );
  return row ?? { today: 0, total: 0 };
}

/** Names of other customers who were paid into this bank account or UPI ID. */
export async function otherNamesOnAccount(q: Query, ticketId: number, accountNo: string | null, upiId: string | null): Promise<string[]> {
  if (!accountNo && !upiId) return [];
  const rows = await q<{ name: string }>(
    `select distinct coalesce(k.legal_name, t.customer_name) as name
       from payments p join tickets t on t.id = p.ticket_id left join ticket_kyc k on k.ticket_id = t.id
      where p.ticket_id <> $1 and p.reversed_at is null
        and (($2::text is not null and p.account_no = $2) or ($3::text is not null and lower(p.upi_id) = lower($3)))`,
    [ticketId, accountNo, upiId],
  );
  return rows.map((r) => r.name);
}

// ---------- hold list ----------

export type Hold = {
  id: number; name: string; phone: string; id_number: string; account_no: string;
  source: "police" | "internal"; note: string; active: boolean; added_by_name: string | null; added_at: Date;
  fir_number: string | null; police_station: string | null; notice_file: number | null;
};

export async function listHolds(): Promise<Hold[]> {
  return query<Hold>(
    `select h.*, u.name as added_by_name from hold_list h left join users u on u.id = h.added_by order by h.active desc, h.id desc`,
  );
}

/**
 * The first active hold that matches this person. Phone, ID and account are exact after normalisation.
 * A name matches when the same words appear, so a reordered name is still caught. Date of birth is not on the hold list.
 */
export async function holdMatch(d: { phone?: string; idNumber?: string; accountNo?: string; name?: string; address?: string }, q: Query = query): Promise<Hold | null> {
  const holds = await q<Hold>("select h.*, null as added_by_name from hold_list h where h.active");
  for (const h of holds) {
    const why = identityMatch(
      { phone: d.phone, idNumber: d.idNumber, account: d.accountNo, name: d.name, address: d.address },
      { phone: h.phone, idNumber: h.id_number, account: h.account_no, name: h.name },
    );
    const named = d.name && h.name && nameTokens(d.name).length >= 2 && nameScore(d.name, h.name) >= 1;
    const strong = why.some((r) => r !== "name-dob");
    if (strong || named) return h;
  }
  return null;
}

export async function holdNames(): Promise<string[]> {
  return (await query<{ name: string }>("select name from hold_list where active and name <> ''")).map((r) => r.name);
}

// ---------- audit and register ----------

export type Audit = { id: number; action: string; detail: string; created_at: Date; user_name: string | null };

export async function listAudit(limit = 300): Promise<Audit[]> {
  return query<Audit>(
    `select a.id, a.action, a.detail, a.created_at, u.name as user_name
       from audit_log a left join users u on u.id = a.user_id order by a.id desc limit $1`,
    [limit],
  );
}

export type RegisterRow = {
  id: number; number: string; signed_at: Date; customer_name: string; phone: string; total: number | null; paid: number;
  legal_name: string | null; address: string | null; id_type: IdType | null; id_number: string | null; aadhaar_last4: string | null;
  staff: string; items: string | null; gross: number | null; net: number | null; fine: number | null; payments: string;
  status: string; left_reason: string | null;
};

/** Every completed purchase signed between two India dates (inclusive), oldest first. */
export async function purchaseRegister(from: string, to: string, storeId?: number | null): Promise<RegisterRow[]> {
  return query<RegisterRow>(
    `select t.id, t.number, coalesce(t.signed_at, t.left_at, t.created_at) as signed_at, t.customer_name, t.phone, t.total, t.status, t.left_reason,
            (select coalesce(sum(p.amount), 0)::int from payments p where p.ticket_id = t.id and p.reversed_at is null) as paid,
            k.legal_name, k.address, k.id_type, k.id_number, k.aadhaar_last4, u.name as staff,
            i.items, i.gross, i.net, i.fine,
            coalesce((select string_agg(p.mode || ' Rs ' || p.amount || coalesce(' ref ' || p.utr, ''), '; ' order by p.id)
                        from payments p where p.ticket_id = t.id and p.reversed_at is null), '') as payments
       from tickets t
       join users u on u.id = t.created_by
       left join ticket_kyc k on k.ticket_id = t.id
       left join lateral (
         select string_agg(it.description || ' ' || (it.gross_weight - it.deduct_weight)::numeric(10,2) || ' g at ' || it.purity || '%', '; ' order by it.id) as items,
                sum(it.gross_weight)::float8 as gross, sum(it.gross_weight - it.deduct_weight)::float8 as net,
                sum((it.gross_weight - it.deduct_weight) * it.purity / 100)::float8 as fine
           from ticket_items it
          where it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
       ) i on true
      where (
          (t.status = 'signed' and (t.signed_at at time zone 'Asia/Kolkata')::date between $1::date and $2::date)
          or (t.status = 'declined' and (t.created_at at time zone 'Asia/Kolkata')::date between $1::date and $2::date)
          or (t.left_at is not null and (t.left_at at time zone 'Asia/Kolkata')::date between $1::date and $2::date)
        )
        and ($3::int is null or t.store_id = $3)
      order by coalesce(t.signed_at, t.left_at, t.created_at)`,
    [from, to, storeId ?? null],
  );
}

// ---------- scales and XRF machines ----------

export type Device = {
  id: number; kind: "scale" | "xrf"; label: string; accuracy_class: "I" | "II" | null; certificate_no: string | null;
  verified_on: string | null; valid_until: string | null; location: "shop" | "portable" | null;
  last_check_on: string | null; check_passed: boolean | null; active: boolean;
};

export async function listDevices(storeId?: number | null): Promise<Device[]> {
  return query<Device>(
    `select id, kind, label, accuracy_class, certificate_no, to_char(verified_on, 'YYYY-MM-DD') as verified_on,
            to_char(valid_until, 'YYYY-MM-DD') as valid_until, location, to_char(last_check_on, 'YYYY-MM-DD') as last_check_on,
            check_passed, active
       from devices
      where ($1::int is null or store_id = $1)
      order by kind, active desc, id`,
    [storeId ?? null],
  );
}

// ---------- custody ----------

export type Custody = { id: number; type: CustodyType; bag_id: string | null; note: string; user_name: string | null; created_at: Date };

export async function getCustody(ticketId: number): Promise<Custody[]> {
  return query<Custody>(
    `select c.id, c.type, c.bag_id, c.note, c.created_at, u.name as user_name
       from custody_events c left join users u on u.id = c.user_id where c.ticket_id = $1 order by c.id`,
    [ticketId],
  );
}
