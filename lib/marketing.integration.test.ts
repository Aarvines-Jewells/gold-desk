import assert from "node:assert/strict";
import { test } from "node:test";
import { bookAgentAppointment } from "./appointments-agent.ts";
import { recordCall } from "./calls.ts";
import { captureLead } from "./lead-capture.ts";
import { MARKETING_SCHEMA } from "./marketing-schema.ts";
import { fetchMetaLead, handleMetaWebhook } from "./meta.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";
import { OS_SCHEMA_V3 } from "./os-schema-v3.ts";
import type { Query } from "./query.ts";
import { SCHEMA } from "./schema.ts";
import { lookupTrackingNumber } from "./tracking.ts";

const baseUrl = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL || "";
const url = baseUrl ? baseUrl.replace(/\/[^/]+$/, "/golddesk_mkt_int") : "";

async function withDb(fn: (q: Query, exec: (sql: string) => Promise<void>) => Promise<void>) {
  if (url) {
    const postgres = (await import("postgres")).default;
    const admin = postgres(baseUrl.replace(/\/[^/]+$/, "/postgres"), { max: 1, prepare: false, onnotice: () => {} });
    await admin.unsafe("drop database if exists golddesk_mkt_int");
    await admin.unsafe("create database golddesk_mkt_int owner golddesk");
    await admin.end({ timeout: 2 });
    const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.unsafe("drop schema public cascade; create schema public;");
      const exec = async (text: string) => { await sql.unsafe(text); };
      const q: Query = async (text, params = []) => (await sql.unsafe(text, params as never[])) as never;
      await fn(q, exec);
    } finally {
      await sql.end({ timeout: 2 });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  const q: Query = async (text, params = []) => (await db.query(text, params)).rows as never;
  await fn(q, async (text) => { await db.exec(text); });
  await db.close();
}

async function boot(exec: (sql: string) => Promise<void>) {
  await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);
}

test("marketing schema applies on a database that already has a signed ticket", async () => {
  await withDb(async (q, exec) => {
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2);
    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x')");
    const [{ id: uid }] = await q<{ id: number }>("select id from users limit 1");
    const [{ id: sid }] = await q<{ id: number }>("select id from stores where code = 'GGN'");
    await q(
      `insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
       values ('GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', $1, $2, now(), 10000)`,
      [uid, sid],
    );
    await exec(MARKETING_SCHEMA);
    await exec(MARKETING_SCHEMA);
    await exec(OS_SCHEMA_V3);
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);
    const ticket = await q<{ status: string; customer_name: string }>("select status, customer_name from tickets where number = 'GD-00003'");
    assert.equal(ticket[0].status, "signed");
    assert.equal(ticket[0].customer_name, "Prod Seller");
    await assert.rejects(() => q("update tickets set customer_name = 'Hacked' where number = 'GD-00003'"), /signed and can no longer be changed/);
    const tables = await q<{ tablename: string }>("select tablename from pg_tables where tablename in ('tracking_numbers','call_logs')");
    assert.equal(tables.length, 2);
    const cols = await q<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'leads' and column_name in ('gclid','fbclid','wbraid','gbraid')");
    assert.equal(cols.length, 4);
  });
});

test("channel attribution, tracking numbers, calls, Meta leads and AI booking", async () => {
  await withDb(async (q, exec) => {
    await boot(exec);
    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x')");
    const [{ id: sid }] = await q<{ id: number }>("select id from stores where code = 'GGN'");
    await q("update stores set hours = '10:00-19:00', phone = '9319955376', address = 'MG Road' where id = $1", [sid]);
    await q("insert into pincode_routes (pincode, store_id) values ('122001', $1)", [sid]);
    await q("insert into tracking_numbers (phone, store_id, channel, campaign_label) values ('8011110001', $1, 'gmb', 'GMB Gurugram')", [sid]);
    await q("insert into tracking_numbers (phone, store_id, channel, campaign_label) values ('8011110002', $1, 'google_ads', 'Search gold')", [sid]);

    const google = await captureLead(q, {
      name: "Google lead", phone: "9811100001", channel: "google", source: "google",
      clicks: { gclid: "Cj0TEST", utm_source: "google", utm_medium: "cpc" },
    });
    assert.ok(!("error" in google));
    if (!("error" in google)) assert.equal(google.channel, "google_ads");
    const ig = await captureLead(q, { name: "IG lead", phone: "9811100002", channel: "instagram", source: "instagram" });
    assert.ok(!("error" in ig));
    if (!("error" in ig)) assert.equal(ig.channel, "instagram");
    const stored = await q<{ channel: string; gclid: string }>("select channel, gclid from leads where phone = '9811100001'");
    assert.equal(stored[0].channel, "google_ads");
    assert.equal(stored[0].gclid, "Cj0TEST");

    const hit = await lookupTrackingNumber(q, "+91 80111 10001");
    assert.equal(hit?.channel, "gmb");
    assert.equal(hit?.store_id, sid);

    const call = await recordCall(q, {
      CallSid: "exo-99", CallFrom: "09811100003", CallTo: "08011110001", CallStatus: "completed", CallDuration: "55",
      RecordingUrl: "https://example.test/rec.mp3",
    });
    assert.equal(call.channel, "gmb");
    assert.ok(call.leadId);
    const logged = await q<{ outcome: string; recording_url: string; lead_id: number }>("select outcome, recording_url, lead_id from call_logs where external_call_id = 'exo-99'");
    assert.equal(logged[0].outcome, "answered");
    assert.equal(logged[0].recording_url, "https://example.test/rec.mp3");

    const eleven = await recordCall(q, {
      type: "post_call_transcription",
      data: {
        conversation_id: "el-1",
        transcript: [{ role: "user", message: "What is 22K?" }],
        analysis: { transcript_summary: "Asked 22K rate", call_successful: "success" },
        metadata: { phone_call: { external_number: "9811100004", agent_number: "8011110002" } },
      },
    });
    assert.equal(eleven.channel, "google_ads");
    const elLog = await q<{ transcript: string; ai_handled: boolean }>("select transcript, ai_handled from call_logs where external_call_id = 'el-1'");
    assert.match(elLog[0].transcript, /22K/);
    assert.equal(elLog[0].ai_handled, true);

    delete process.env.META_PAGE_ACCESS_TOKEN;
    const mocked = await fetchMetaLead("lead-1", {
      field_data: [
        { name: "full_name", values: ["Meta Buyer"] },
        { name: "phone_number", values: ["9811100005"] },
        { name: "pincode", values: ["122001"] },
      ],
      campaign_name: "Lead form",
    });
    assert.equal(mocked?.phone, "9811100005");
    const meta = await handleMetaWebhook(q, {
      object: "page",
      entry: [{
        changes: [{
          field: "leadgen",
          value: {
            leadgen_id: "lead-1",
            field_data: [
              { name: "full_name", values: ["Meta Buyer"] },
              { name: "phone_number", values: ["9811100005"] },
              { name: "pincode", values: ["122001"] },
            ],
          },
        }],
      }],
    });
    assert.equal(meta.leads.length, 1);
    const metaLead = await q<{ channel: string }>("select channel from leads where phone = '9811100005'");
    assert.equal(metaLead[0].channel, "meta_ads");

    const wa = await handleMetaWebhook(q, {
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: "919811100006", profile: { name: "WA" } }], messages: [{ from: "919811100006", text: { body: "Rate?" } }] } }] }],
    });
    assert.equal(wa.leads.length, 1);
    const waMsg = await q<{ body: string; direction: string }>(
      "select body, direction from lead_messages where lead_id = $1",
      [wa.leads[0]],
    );
    assert.equal(waMsg[0]?.body, "Rate?");
    assert.equal(waMsg[0]?.direction, "inbound");
    const igDm = await handleMetaWebhook(q, {
      object: "instagram",
      entry: [{ messaging: [{ sender: { id: "ig-user-1" }, message: { text: "Do you buy gold?" } }] }],
    });
    assert.equal(igDm.leads.length, 1);
    const igLead = await q<{ channel: string }>("select channel from leads where phone = 'ig:ig-user-1'");
    assert.equal(igLead[0].channel, "instagram");
    const igMsg = await q<{ body: string }>("select body from lead_messages where lead_id = $1", [igDm.leads[0]]);
    assert.equal(igMsg[0]?.body, "Do you buy gold?");

    const booked = await bookAgentAppointment(q, {
      name: "Caller", phone: "9811100007", pincode: "122001", store_code: "GGN",
      slot_at: "2026-12-29T11:00:00+05:30", visit_type: "shop", channel: "gmb",
    });
    assert.ok(!("error" in booked));
    if (!("error" in booked)) {
      assert.equal(booked.store.code, "GGN");
      assert.equal(booked.store.hours, "10:00-19:00");
      assert.equal(booked.visitType, "shop");
    }
  });
});
