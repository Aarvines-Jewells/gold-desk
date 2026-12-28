import assert from "node:assert/strict";
import { test } from "node:test";
import { SCHEMA } from "./schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";
import { MARKETING_SCHEMA } from "./marketing-schema.ts";
import { OS_SCHEMA_V3 } from "./os-schema-v3.ts";

const url = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL || "";

async function withDb(fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<void>) {
  if (url) {
    const postgres = (await import("postgres")).default;
    const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.unsafe("drop schema public cascade; create schema public;");
      await sql.unsafe(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);
      await fn(async (text, params = []) => (await sql.unsafe(text, params as never[])) as unknown as Record<string, unknown>[]);
    } finally {
      await sql.end({ timeout: 2 });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);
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

async function withFreshDb(fn: (exec: (sql: string) => Promise<void>, q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<void>) {
  if (url) {
    const postgres = (await import("postgres")).default;
    const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.unsafe("drop schema public cascade; create schema public;");
      await fn(
        async (text) => { await sql.unsafe(text); },
        async (text, params = []) => (await sql.unsafe(text, params as never[])) as unknown as Record<string, unknown>[],
      );
    } finally {
      await sql.end({ timeout: 2 });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await fn(
    async (text) => { await db.exec(text); },
    async (text, params = []) => (await db.query(text, params)).rows as Record<string, unknown>[],
  );
  await db.close();
}

test("v2 startup backfill succeeds on a database that already has signed, declined and void tickets", async () => {
  await withFreshDb(async (exec, q) => {
    await exec(SCHEMA + OS_SCHEMA);
    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x')");
    const [{ id: uid }] = await q("select id from users limit 1") as { id: number }[];
    const [{ id: sid }] = await q("select id from stores where code = 'GGN'") as { id: number }[];
    await q(
      `insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
       values ('GD-00003', 'signed', 'Prod Seller', '98765 43210', 'walkin', 'shop', $1, $2, now(), 10000)`,
      [uid, sid],
    );
    await q(
      `insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id)
       values ('GD-00004', 'declined', 'Declined Seller', '9876543211', 'walkin', 'shop', $1, $2)`,
      [uid, sid],
    );
    await q(
      `insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id)
       values ('GD-00005', 'void', 'Void Seller', '9876543212', 'walkin', 'shop', $1, $2)`,
      [uid, sid],
    );
    const [{ id: tid }] = await q("select id from tickets where number = 'GD-00003'") as { id: number }[];
    await q(
      `insert into payments (ticket_id, mode, amount, utr, phone_key, paid_by, store_id)
       values ($1, 'upi', 10000, 'UTRTEST1', '9876543210', $2, $3)`,
      [tid, uid, sid],
    );

    await exec(OS_SCHEMA_V2);
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);

    const keys = await q("select number, phone_key from tickets order by number") as { number: string; phone_key: string }[];
    assert.deepEqual(keys.map((r) => r.phone_key), ["9876543210", "9876543211", "9876543212"]);

    await assert.rejects(
      () => q("update tickets set customer_name = 'Hacked' where number = 'GD-00003'"),
      /signed and can no longer be changed/,
    );
    await assert.rejects(
      () => q("update tickets set customer_name = 'Hacked' where number = 'GD-00004'"),
      /declined and can no longer be changed/,
    );
  });
});
