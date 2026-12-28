import "server-only";
import { cookies } from "next/headers";
import type { User } from "./auth";
import { query } from "./db";
import { MULTI_STORE } from "./rbac";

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

export async function mappedStoreIds(user: User): Promise<number[]> {
  const rows = await query<{ store_id: number }>("select store_id from user_stores where user_id = $1", [user.id]);
  const ids = rows.map((r) => r.store_id);
  if (user.store_id && !ids.includes(user.store_id)) ids.push(user.store_id);
  return ids;
}

export async function storesForUser(user: User, all = false): Promise<StoreRow[]> {
  const stores = await listStores(all || user.role === "owner");
  if (user.role === "owner") return stores;
  const ids = await mappedStoreIds(user);
  if (MULTI_STORE.includes(user.role) && ids.length === 0) return stores.filter((s) => !s.is_test);
  return stores.filter((s) => ids.includes(s.id));
}

/** null means the viewer is looking at every store they are allowed to see. */
export async function viewStoreId(user: User): Promise<number | null> {
  const allowed = await storesForUser(user, user.role === "owner");
  const allowedIds = new Set(allowed.map((s) => s.id));
  if (!MULTI_STORE.includes(user.role) && user.role !== "owner") {
    const home = user.store_id ?? [...allowedIds][0] ?? await defaultStoreId();
    return home;
  }
  const raw = (await cookies()).get("gd_store")?.value;
  if (!raw || raw === "all") return user.role === "owner" || allowed.length !== 1 ? null : allowed[0].id;
  const id = Number(raw);
  if (!Number.isInteger(id) || (user.role !== "owner" && !allowedIds.has(id))) {
    return allowed[0]?.id ?? await defaultStoreId();
  }
  const [row] = await query("select 1 from stores where id = $1", [id]);
  return row ? id : null;
}

/** Where a new ticket, expense or rate publish is filed. */
export async function writeStoreId(user: User): Promise<number> {
  const view = await viewStoreId(user);
  if (view) return view;
  if (user.store_id) return user.store_id;
  const ids = await mappedStoreIds(user);
  return ids[0] ?? await defaultStoreId();
}

export async function canSeeStore(user: User, storeId: number | null): Promise<boolean> {
  if (!storeId) return user.role === "owner";
  if (user.role === "owner") return true;
  const ids = await mappedStoreIds(user);
  if (ids.includes(storeId)) return true;
  return user.store_id === storeId;
}
