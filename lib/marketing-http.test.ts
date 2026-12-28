import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { SCHEMA } from "./schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";

const url = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL
  || "postgres://golddesk:golddesk@127.0.0.1:5432/golddesk_mkt";

async function waitFor(child: ChildProcess, port: number) {
  const start = Date.now();
  while (Date.now() - start < 40_000) {
    if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(2000) });
      if (res.status && res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("server did not start");
}

test("marketing webhooks, Meta handshake, rates and booking on a DB that already has a signed ticket", async (t) => {
  if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) {
    t.skip("production build is required for next start");
    return;
  }
  let sql: { unsafe: (t: string, p?: never[]) => Promise<unknown>; end: (o?: { timeout: number }) => Promise<void> } | null = null;
  try {
    const postgres = (await import("postgres")).default;
    const admin = postgres("postgres://golddesk:golddesk@127.0.0.1:5432/postgres", { max: 1, prepare: false, onnotice: () => {} });
    await admin.unsafe("drop database if exists golddesk_mkt");
    await admin.unsafe("create database golddesk_mkt owner golddesk");
    await admin.end({ timeout: 2 });
    sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  } catch {
    t.skip("throwaway Postgres is not available");
    return;
  }

  await sql.unsafe(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2);
  await sql.unsafe(`
    insert into users (email, name, role, password_hash) values ('owner@http.test', 'Owner', 'owner', 'x');
    insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
    select 'GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', u.id, s.id, now(), 10000
      from users u, stores s where s.code = 'GGN' limit 1;
  `);
  await sql.end({ timeout: 2 });

  const port = 3018;
  const child = spawn(new URL("../node_modules/.bin/next", import.meta.url).pathname, ["start", "--port", String(port)], {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      DATABASE_URL: url,
      SESSION_SECRET: "dev-secret-dev-secret-dev-secret-12",
      OWNER_EMAIL: "owner@http.test",
      OWNER_PASSWORD: "password12",
      APP_URL: `http://127.0.0.1:${port}`,
      NODE_ENV: "production",
      LEAD_WEBHOOK_SECRET: "test-lead-secret",
      CALL_WEBHOOK_SECRET: "test-call-secret",
      AI_AGENT_SECRET: "test-ai-secret",
      META_WEBHOOK_VERIFY_TOKEN: "test-verify",
      META_APP_SECRET: "test-app-secret",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let log = "";
  child.stdout?.on("data", (d) => { log += d; });
  child.stderr?.on("data", (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;

  try {
    await waitFor(child, port);

    const noSecret = await fetch(`${base}/api/leads/inbound`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "X", phone: "9811122334", channel: "google_ads" }),
    });
    assert.equal(noSecret.status, 401, log);

    const google = await fetch(`${base}/api/leads/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-lead-secret" },
      body: JSON.stringify({ name: "Google Lead", phone: "9811122334", channel: "google_ads", gclid: "Cj0HTTP", source: "google_ads" }),
    });
    assert.equal(google.status, 200, await google.clone().text() + log);
    const googleBody = await google.json() as { channel: string; lead_id: number };
    assert.equal(googleBody.channel, "google_ads");

    const ig = await fetch(`${base}/api/leads/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-lead-secret" },
      body: JSON.stringify({ name: "IG Lead", phone: "9811122335", source: "instagram" }),
    });
    const igBody = await ig.json() as { channel: string };
    assert.equal(igBody.channel, "instagram");

    const challenge = await fetch(`${base}/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=998877`);
    assert.equal(challenge.status, 200);
    assert.equal(await challenge.text(), "998877");

    const metaPayload = JSON.stringify({
      object: "page",
      entry: [{ id: "p1", changes: [{ field: "leadgen", value: { leadgen_id: "lg-http" } }] }],
      _test_lead: { name: "Meta Form", phone: "9811122337", pincode: "122001", campaign_name: "Lead form" },
    });
    const metaSig = "sha256=" + createHmac("sha256", "test-app-secret").update(metaPayload).digest("hex");
    const meta = await fetch(`${base}/api/webhooks/meta`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hub-signature-256": metaSig },
      body: metaPayload,
    });
    assert.equal(meta.status, 200, await meta.clone().text() + log);
    const metaBody = await meta.json() as { lead_ids: number[] };
    assert.ok(metaBody.lead_ids.length >= 1);

    const waPayload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [{ changes: [{ value: { contacts: [{ wa_id: "919811122338", profile: { name: "WA" } }], messages: [{ from: "919811122338", id: "wamid.http", text: { body: "hi" } }] } }] }],
    });
    const waSig = "sha256=" + createHmac("sha256", "test-app-secret").update(waPayload).digest("hex");
    const wa = await fetch(`${base}/api/webhooks/meta`, {
      method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": waSig }, body: waPayload,
    });
    assert.equal(wa.status, 200, await wa.clone().text() + log);

    const rates = await fetch(`${base}/api/rates`);
    assert.equal(rates.status, 200);
    const ratesBody = await rates.json() as { stores: unknown[]; payouts: unknown[] };
    assert.ok(Array.isArray(ratesBody.stores));

    const book = await fetch(`${base}/api/appointments/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-ai-secret" },
      body: JSON.stringify({ name: "AI Caller", phone: "9811122339", store_code: "GGN", slot_at: "2026-12-30T11:00:00+05:30", visit_type: "shop" }),
    });
    assert.equal(book.status, 200, await book.clone().text() + log);
    const booked = await book.json() as { confirmation: string; store: { code: string } };
    assert.equal(booked.store.code, "GGN");
    assert.match(booked.confirmation, /GGN|Aarvines|Gurugram|Store visit/);

    const call = await fetch(`${base}/api/calls/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-call-secret" },
      body: JSON.stringify({ CallSid: "exo-http", CallFrom: "09811122340", CallTo: "08040001111", Status: "completed", DialCallDuration: "12" }),
    });
    assert.equal(call.status, 200, await call.clone().text() + log);

    const pg = (await import("postgres")).default;
    const check = pg(url, { max: 1, prepare: false, onnotice: () => {} });
    const signed = await check.unsafe("select customer_name from tickets where number = 'GD-00003'") as { customer_name: string }[];
    assert.equal(signed[0].customer_name, "Prod Seller");
    const channels = await check.unsafe("select channel from leads where phone in ('9811122334','9811122335') order by phone") as { channel: string }[];
    assert.deepEqual(channels.map((c) => c.channel), ["google_ads", "instagram"]);
    await check.end({ timeout: 2 });
    assert.equal(/gd_ticket_frozen|can no longer be changed/.test(log), false, log);
  } finally {
    if (child.pid) {
      try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    }
    await new Promise((r) => setTimeout(r, 300));
    if (child.pid && child.exitCode === null) {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  }
});
