import assert from "node:assert/strict";
import { test } from "node:test";
import { SCHEMA } from "./schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";

const url = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL || "";

async function withDb(fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<void>) {
  if (url) {
    const postgres = (await import("postgres")).default;
    const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.unsafe("drop schema public cascade; create schema public;");
      await sql.unsafe(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2);
      await fn(async (text, params = []) => (await sql.unsafe(text, params as never[])) as unknown as Record<string, unknown>[]);
    } finally {
      await sql.end({ timeout: 2 });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2);
  await fn(async (text, params = []) => (await db.query(text, params)).rows as Record<string, unknown>[]);
  await db.close();
}

test("v2 schema applies, keeps compliance constraints, and runs treasury workflow", async () => {
  await withDb(async (q) => {
    const roles = await q("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'users_role_check'");
    assert.match(String(roles[0]?.def ?? ""), /area_manager/);
    assert.match(String(roles[0]?.def ?? ""), /treasury/);

    const aadhaar = await q("select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'ticket_kyc'::regclass and contype = 'c'");
    assert.ok(aadhaar.some((r) => String(r.def).includes("12") || String(r.def).includes("aadhaar")));

    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x'), ('mgr@test', 'Mgr', 'manager', 'x')");
    const stores = await q("select id from stores where code = 'GGN'");
    const ggn = Number(stores[0].id);
    await q("insert into stores (code, name, city) values ('DEL', 'Delhi', 'Delhi')");
    const delhi = Number((await q("select id from stores where code = 'DEL'"))[0].id);

    await q("insert into cash_topups (number, store_id, amount, reason, requested_by) values ('TU/26-27/0001', $1, 75000, 'low drawer', 2)", [ggn]);
    await q("insert into approvals (kind, store_id, amount, maker_id, ref_table, ref_id, note) values ('topup', $1, 75000, 2, 'cash_topups', 1, 'low drawer')", [ggn]);
    await q("update approvals set status = 'approved', checker_id = 1, decided_at = now() where id = 1");
    await q("update cash_topups set status = 'approved', approved_by = 1 where id = 1");

    await q(`insert into inter_transfers (number, kind, from_store, to_store, amount, created_by, status)
             values ('XT/26-27/0001', 'cash', $1, $2, 20000, 1, 'draft')`, [ggn, delhi]);
    await q("update inter_transfers set status = 'in_transit' where id = 1");
    await q("update inter_transfers set status = 'received', verified_amount = 20000 where id = 1");
    const xfer = await q("select status from inter_transfers where id = 1");
    assert.equal(xfer[0].status, "received");

    await q("insert into tickets (customer_name, phone, source, visit_type, created_by, store_id, phone_key) values ('A', '9999900001', 'walkin', 'shop', 1, $1, '9999900001')", [ggn]);
    const hit = await q("select id from tickets where phone_key = $1", ["9999900001"]);
    assert.equal(hit.length, 1);

    const loan = await q("select tablename from pg_tables where tablename like '%pledge%' or tablename like '%gold_loan%'");
    assert.equal(loan.length, 0);
  });
});
