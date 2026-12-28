import "server-only";
import type { Query } from "./db";
import { query } from "./db";
import { defaultLimit, needsChecker, type Role } from "./rbac";

export async function limitFor(role: Role, kind: "payout" | "topup" | "transfer", storeId: number | null, q: Query = query): Promise<number> {
  const [row] = await q<{ max_amount: number }>(
    `select max_amount from approval_limits
      where role = $1 and kind = $2 and (store_id = $3 or store_id is null)
      order by store_id nulls last limit 1`,
    [role, kind, storeId],
  );
  return row?.max_amount ?? defaultLimit(role, kind);
}

export async function queueApproval(q: Query, p: {
  kind: "payout" | "topup" | "transfer"; storeId: number | null; amount: number; makerId: number;
  refTable: string; refId: number; payload?: unknown; note?: string;
}): Promise<number> {
  const [{ id }] = await q<{ id: number }>(
    `insert into approvals (kind, store_id, amount, maker_id, ref_table, ref_id, payload, note)
     values ($1,$2,$3,$4,$5,$6,$7::text::jsonb,$8) returning id`,
    [p.kind, p.storeId, p.amount, p.makerId, p.refTable, p.refId, JSON.stringify(p.payload ?? {}), p.note ?? ""],
  );
  return id;
}

export async function payoutNeedsApproval(role: Role, amount: number, storeId: number | null): Promise<boolean> {
  return needsChecker(amount, await limitFor(role, "payout", storeId));
}
