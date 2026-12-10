import "server-only";
import { cookies } from "next/headers";
import type { User } from "./auth";
import { query } from "./db";

export type StoreRow = {
  id: number; code: string; name: string; legal_name: string; gstin: string | null;
  address: string; city: string; state_code: string; pincode: string; phone: string;
  opening_cash: number; voucher_prefix: string; active: boolean; is_test: boolean;
};

const COLS = `id, code, name, legal_name, gstin, address, city, state_code, pincode, phone, opening_cash, voucher_prefix, active, is_test`;

export async function listStores(all = false): Promise<StoreRow[]> {
  return query<StoreRow>(`select ${COLS} from stores ${all ? "" : "where active"} order by is_test, name`);
}

export async function getStore(id: number): Promise<StoreRow | null> {
  const [row] = await query<StoreRow>(`select ${COLS} from stores where id = $1`, [id]);
  return row ?? null;
}

export async function defaultStoreId(): Promise<number> {
  const [row] = await query<{ id: number }>("select id from stores where code = 'GGN' order by id limit 1");
  if (row) return row.id;
  const [any] = await query<{ id: number }>("select id from stores order by id limit 1");
  if (!any) throw new Error("No store is set up");
  return any.id;
}

/** null means the owner is looking at every store. Everyone else is held to their own store. */
export async function viewStoreId(user: User): Promise<number | null> {
  if (user.role !== "owner") {
    const [u] = await query<{ store_id: number | null }>("select store_id from users where id = $1", [user.id]);
    return u?.store_id ?? await defaultStoreId();
  }
  const raw = (await cookies()).get("gd_store")?.value;
  if (!raw || raw === "all") return null;
  const id = Number(raw);
  if (!Number.isInteger(id)) return null;
  const [row] = await query("select 1 from stores where id = $1", [id]);
  return row ? id : null;
}

/** Where a new ticket, expense or rate publish is filed. */
export async function writeStoreId(user: User): Promise<number> {
  const view = await viewStoreId(user);
  if (view) return view;
  const [u] = await query<{ store_id: number | null }>("select store_id from users where id = $1", [user.id]);
  return u?.store_id ?? await defaultStoreId();
}
