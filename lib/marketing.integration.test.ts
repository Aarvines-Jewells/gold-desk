import assert from "node:assert/strict";
import { test } from "node:test";
import { SCHEMA } from "./schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";
import { OS_SCHEMA_V3 } from "./os-schema-v3.ts";
import { bookInboundAppointment, conversionFacts, lookupTrackingNumber, recordCall, upsertLead } from "./intake.ts";
import { leadFromInboundBody } from "./intake.ts";

const url = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL || "";

type Q = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

async function withDb(fn: (q: Q) => Promise<void>) {
  if (url) {
    const postgres = (await import("postgres")).default;
    const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.unsafe("drop schema public cascade; create schema public;");
      await sql.unsafe(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + OS_SCHEMA_V3);
      await fn(async (text, params = []) => (await sql.unsafe(text, params as never[])) as unknown as Record<string, unknown>[]);
    } finally {
      await sql.end({ timeout: 2 });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await db.exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + OS_SCHEMA_V3);
  await fn(async (text, params = []) => (await db.query(text, params)).rows as Record<string, unknown>[]);
  await db.close();
}

async function withFreshDb(fn: (exec: (sql: string) => Promise<void>, q: Q) => Promise<void>) {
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

test("v3 schema is additive on a database that already has a signed ticket", async () => {
  await withFreshDb(async (exec, q) => {
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2);
    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x')");
    const [{ id: uid }] = await q("select id from users limit 1") as { id: number }[];
    const [{ id: sid }] = await q("select id from stores where code = 'GGN'") as { id: number }[];
    await q(
      `insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total, phone_key)
       values ('GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', $1, $2, now(), 10000, '9876543210')`,
      [uid, sid],
    );
    await exec(OS_SCHEMA_V3);
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + OS_SCHEMA_V3);
    const ticket = await q("select number, status, customer_name from tickets where number = 'GD-00003'") as { number: string; status: string; customer_name: string }[];
    assert.equal(ticket[0].customer_name, "Prod Seller");
    await assert.rejects(
      () => q("update tickets set customer_name = 'Hacked' where number = 'GD-00003'"),
      /signed and can no longer be changed/,
    );
    const tables = await q("select tablename from pg_tables where tablename in ('tracking_numbers','call_logs')");
    assert.equal(tables.length, 2);
    const loan = await q("select tablename from pg_tables where tablename like '%pledge%' or tablename like '%gold_loan%'");
    assert.equal(loan.length, 0);

    await q(
      `insert into leads (store_id, name, phone, channel, source) values ($1, 'Ads Lead', '9811122334', 'google_ads', 'google_ads')`,
      [sid],
    );
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + OS_SCHEMA_V3);
    const kept = await q("select channel from leads where phone = '9811122334'") as { channel: string }[];
    assert.equal(kept[0].channel, "google_ads");
  });
});

test("inbound mapping, tracking numbers, calls, booking and conversion facts", async () => {
  await withDb(async (q) => {
    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x')");
    const [{ id: sid }] = await q("select id from stores where code = 'GGN'") as { id: number }[];
    await q("insert into pincode_routes (pincode, store_id) values ('122001', $1)", [sid]);
    await q(
      `insert into tracking_numbers (phone, phone_key, store_id, channel, campaign_label, active)
       values ('08041230001', '8041230001', $1, 'google_ads', 'Search Gurugram', true)`,
      [sid],
    );

    const inbound = leadFromInboundBody({ name: "Google lead", phone: "9811122334", channel: "google_ads", gclid: "Cj0TEST", pincode: "122001" });
    assert.equal(inbound.channel, "google_ads");
    const leadId = await upsertLead(q as never, {
      storeId: sid, name: inbound.name, phone: inbound.phone!, channel: inbound.channel, source: inbound.source,
      pincode: inbound.pincode, click: inbound.click,
    });
    const stored = await q("select channel, gclid from leads where id = $1", [leadId]) as { channel: string; gclid: string }[];
    assert.equal(stored[0].channel, "google_ads");
    assert.equal(stored[0].gclid, "Cj0TEST");

    const ig = leadFromInboundBody({ name: "IG", phone: "9811122335", source: "instagram" });
    assert.equal(ig.channel, "instagram");

    const tracked = await lookupTrackingNumber(q as never, "080-4123-0001");
    assert.equal(tracked?.channel, "google_ads");
    assert.equal(tracked?.store_id, sid);

    const call = await recordCall(q as never, {
      CallSid: "exo-99", CallFrom: "09811122336", CallTo: "08041230001", Status: "completed",
      DialCallDuration: "40", RecordingUrl: "https://example.test/a.mp3",
    });
    assert.equal(call.channel, "google_ads");
    assert.ok(call.leadId);
    const logs = await q("select outcome, recording_url, to_number from call_logs where id = $1", [call.callId]) as { outcome: string; recording_url: string }[];
    assert.equal(logs[0].outcome, "answered");
    assert.equal(logs[0].recording_url, "https://example.test/a.mp3");

    const booked = await bookInboundAppointment(q as never, {
      name: "Caller", phone: "9811122336", store_code: "GGN", slot_at: "2026-12-29T11:00:00+05:30", visit_type: "shop",
    });
    assert.equal("error" in booked, false);
    if (!("error" in booked)) {
      assert.equal(booked.store.code, "GGN");
      const appt = await q("select visit_type, lead_id from appointments where id = $1", [booked.appointmentId]) as { visit_type: string; lead_id: number }[];
      assert.equal(appt[0].visit_type, "shop");
    }

    await q("insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total) values ('GD-00999', 'signed', 'Google lead', '9811122334', 'google_ads', 'shop', 1, $1, now(), 50000)", [sid]);
    const [{ id: tid }] = await q("select id from tickets where number = 'GD-00999'") as { id: number }[];
    await q("update leads set ticket_id = $1, status = 'won' where id = $2", [tid, leadId]);
    const facts = await conversionFacts(q as never, sid);
    assert.ok(facts.some((f) => f.gclid === "Cj0TEST" && Number(f.total) === 50000));
  });
});
