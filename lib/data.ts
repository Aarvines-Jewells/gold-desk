import "server-only";
import { query } from "./db";
import type { ItemQuote, RateConfig } from "./pricing";
import type { User } from "./auth";

export type Snapshot = { id: number; config: RateConfig; created_at: Date; created_by_name: string };

export async function latestSnapshot(): Promise<Snapshot | null> {
  const [row] = await query<Snapshot>(
    `select s.id, s.config, s.created_at, u.name as created_by_name
       from rate_snapshots s join users u on u.id = s.created_by
      order by s.id desc limit 1`,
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

export type Brand = { brandName: string; legalName: string; cashLimit: number; address: string; phone: string };
export const DEFAULT_BRAND: Brand = {
  brandName: "Gold Desk",
  legalName: "Aarvines Jewells Pvt Ltd",
  cashLimit: 10000,
  address: "",
  phone: "",
};

export async function getBrand(): Promise<Brand> {
  const [row] = await query<{ value: Partial<Brand> }>("select value from settings where key = 'brand'");
  return { ...DEFAULT_BRAND, ...(row?.value ?? {}) };
}

export type Ticket = {
  id: number;
  number: string;
  status: "draft" | "signed" | "declined";
  customer_name: string;
  phone: string;
  source: string;
  visit_type: "shop" | "doorstep";
  address: string | null;
  snapshot_id: number | null;
  total: number | null;
  signature: string | null;
  signed_at: Date | null;
  verify_code: string | null;
  created_by: number;
  created_by_name: string;
  created_at: Date;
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
};

const TICKET_COLS = `t.*, u.name as created_by_name`;

/** Field executives see only their own tickets. */
function scope(user: User, n: number) {
  return user.role === "field" ? { sql: ` and t.created_by = $${n}`, params: [user.id] } : { sql: "", params: [] };
}

export async function listTickets(user: User): Promise<Ticket[]> {
  const s = scope(user, 1);
  return query<Ticket>(
    `select ${TICKET_COLS} from tickets t join users u on u.id = t.created_by
      where true${s.sql} order by t.id desc limit 200`,
    s.params,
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
            purity::float8 as purity, purity_source, calc, payout
       from ticket_items where ticket_id = $1 order by id`,
    [ticketId],
  );
}
