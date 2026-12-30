import assert from "node:assert/strict";
import { test } from "node:test";
import { MARKETING_SCHEMA } from "./marketing-schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";
import { OS_SCHEMA_V3 } from "./os-schema-v3.ts";
import { OS_SCHEMA_V4 } from "./os-schema-v4.ts";
import { SCHEMA } from "./schema.ts";

const url = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL || "";
const FULL = SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3 + OS_SCHEMA_V4;

async function withDb(fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>, exec: (sql: string) => Promise<void>) => Promise<void>) {
  if (url) {
    const postgres = (await import("postgres")).default;
    const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.unsafe("drop schema public cascade; create schema public;");
      await fn(
        async (text, params = []) => (await sql.unsafe(text, params as never[])) as unknown as Record<string, unknown>[],
        async (text) => { await sql.unsafe(text); },
      );
    } finally {
      await sql.end({ timeout: 2 });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await fn(
    async (text, params = []) => (await db.query(text, params)).rows as Record<string, unknown>[],
    async (text) => { await db.exec(text); },
  );
  await db.close();
}

test("v4 role check accepts marketing and hr and leaves signed GD-00003 frozen", async () => {
  await withDb(async (q, exec) => {
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);
    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x')");
    const [{ id: uid }] = await q("select id from users limit 1") as { id: number }[];
    const [{ id: sid }] = await q("select id from stores where code = 'GGN'") as { id: number }[];
    await q(
      `insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
       values ('GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', $1, $2, now(), 10000)`,
      [uid, sid],
    );

    await exec(OS_SCHEMA_V4);
    await exec(FULL);

    const roles = await q("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'users_role_check'");
    assert.match(String(roles[0]?.def ?? ""), /marketing/);
    assert.match(String(roles[0]?.def ?? ""), /hr/);

    await q("insert into users (email, name, role, password_hash, store_id) values ('mkt@test', 'Meera', 'marketing', 'x', $1), ('hr@test', 'Hari', 'hr', 'x', $1)", [sid]);
    const created = await q("select role from users where email in ('mkt@test','hr@test') order by email");
    assert.deepEqual(created.map((r) => r.role), ["hr", "marketing"]);

    const ticket = await q("select customer_name, status from tickets where number = 'GD-00003'");
    assert.equal(ticket[0].customer_name, "Prod Seller");
    assert.equal(ticket[0].status, "signed");
    await assert.rejects(
      () => q("update tickets set customer_name = 'Hacked' where number = 'GD-00003'"),
      /signed and can no longer be changed/,
    );
  });
});
