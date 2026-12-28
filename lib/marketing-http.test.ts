import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { MARKETING_SCHEMA } from "./marketing-schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";
import { SCHEMA } from "./schema.ts";

const url = "postgres://golddesk:golddesk@127.0.0.1:5432/golddesk_mkt";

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

test("marketing webhooks reject unsigned posts and accept signed channel traffic", async (t) => {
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
    insert into users (email, name, role, password_hash) values ('owner@mkt.test', 'Owner', 'owner', 'x');
    insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
    select 'GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', u.id, s.id, now(), 10000
      from users u, stores s where s.code = 'GGN' limit 1;
  `);
  await sql.unsafe(MARKETING_SCHEMA);
  await sql.end({ timeout: 2 });

  const port = 3018;
  const child = spawn(new URL("../node_modules/.bin/next", import.meta.url).pathname, ["start", "--port", String(port)], {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      DATABASE_URL: url,
      SESSION_SECRET: "dev-secret-dev-secret-dev-secret-12",
      OWNER_EMAIL: "owner@mkt.test",
      OWNER_PASSWORD: "password12",
      APP_URL: `http://127.0.0.1:${port}`,
      NODE_ENV: "production",
      LEAD_WEBHOOK_SECRET: "lead-secret",
      CALL_WEBHOOK_SECRET: "call-secret",
      AI_AGENT_SECRET: "agent-secret",
      META_WEBHOOK_VERIFY_TOKEN: "verify-me",
      META_APP_SECRET: "app-secret",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let log = "";
  child.stdout?.on("data", (d) => { log += d; });
  child.stderr?.on("data", (d) => { log += d; });

  try {
    await waitFor(child, port);
    const base = `http://127.0.0.1:${port}`;
    const open = await fetch(`${base}/api/leads/inbound`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phone: "9811100099", source: "google" }) });
    assert.equal(open.status, 401, log);

    const lead = await fetch(`${base}/api/leads/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer lead-secret" },
      body: JSON.stringify({ name: "Ads", phone: "9811100099", source: "google_ads", gclid: "Cj0HTTP" }),
    });
    assert.equal(lead.status, 200, log);
    const leadJson = await lead.json() as { channel: string };
    assert.equal(leadJson.channel, "google_ads");

    const challenge = await fetch(`${base}/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=abc123`);
    assert.equal(challenge.status, 200, log);
    assert.equal(await challenge.text(), "abc123");

    const metaBody = JSON.stringify({
      object: "page",
      entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "lg-http", field_data: [{ name: "phone_number", values: ["9811100088"] }, { name: "full_name", values: ["Http Meta"] }] } }] }],
    });
    const badMeta = await fetch(`${base}/api/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json" }, body: metaBody });
    assert.equal(badMeta.status, 401, log);
    const sig = "sha256=" + createHmac("sha256", "app-secret").update(metaBody).digest("hex");
    const meta = await fetch(`${base}/api/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sig }, body: metaBody });
    assert.equal(meta.status, 200, log);

    const call = await fetch(`${base}/api/calls/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer call-secret" },
      body: JSON.stringify({ CallSid: "http-call", CallFrom: "9811100077", CallTo: "8011100001", CallStatus: "completed", CallDuration: "12" }),
    });
    assert.equal(call.status, 200, log);

    const book = await fetch(`${base}/api/appointments/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer agent-secret" },
      body: JSON.stringify({ name: "Agent Book", phone: "9811100066", store_code: "GGN", slot_at: "2026-12-29T11:00:00+05:30", visit_type: "shop" }),
    });
    assert.equal(book.status, 200, log);
    const booked = await book.json() as { confirmation: { store: { code: string } } };
    assert.equal(booked.confirmation.store.code, "GGN");

    const rates = await fetch(`${base}/api/rates`);
    assert.equal(rates.status, 200, log);
    const ratesJson = await rates.json() as { stores: { code: string }[]; karat_rates: unknown };
    assert.ok(Array.isArray(ratesJson.stores));
    assert.ok(ratesJson.karat_rates);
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
