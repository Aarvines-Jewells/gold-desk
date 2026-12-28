import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { funnelChannel, mapChannel, readClickIds } from "./channels.ts";
import { parseCallPayload } from "./call-payload.ts";
import { googleConversionCsv, metaCapiEvents, metaConversionCsv } from "./conversions.ts";
import { buildFunnel } from "./funnel.ts";
import { fieldsFromLeadPayload } from "./meta.ts";
import { agentRatesPayload } from "./rates-agent.ts";
import { dialKey } from "./tracking.ts";
import { metaHubChallenge, requireSharedSecret, verifyMetaSignature } from "./webhook-auth.ts";
import { whatsappCloudPayload } from "./whatsapp-cloud.ts";

test("explicit channels stay distinct instead of collapsing into WhatsApp", () => {
  assert.equal(mapChannel("gmb"), "gmb");
  assert.equal(mapChannel("google_ads"), "google_ads");
  assert.equal(mapChannel("google"), "google_ads");
  assert.equal(mapChannel("instagram"), "instagram");
  assert.equal(mapChannel("meta"), "meta_ads");
  assert.equal(mapChannel("website"), "website");
  assert.equal(mapChannel("web"), "website");
  assert.equal(mapChannel("direct_call"), "direct_call");
  assert.equal(mapChannel("whatsapp"), "whatsapp");
  assert.equal(mapChannel("walk_in"), "walk_in");
  assert.equal(mapChannel("referral"), "referral");
  assert.equal(funnelChannel("web", "rate-board"), "website");
  assert.equal(funnelChannel("meta", ""), "meta_ads");
});

test("click IDs are read from webhook bodies and query strings", () => {
  const ids = readClickIds({ gclid: "Cj0", fbclid: "IwAR", wbraid: "w", gbraid: "g", utm_term: "gold", utm_content: "ad1" });
  assert.equal(ids.gclid, "Cj0");
  assert.equal(ids.fbclid, "IwAR");
  assert.equal(ids.utm_term, "gold");
});

test("webhook secrets are required and compared strictly", () => {
  const prev = process.env.LEAD_WEBHOOK_SECRET;
  delete process.env.LEAD_WEBHOOK_SECRET;
  const missing = requireSharedSecret(new Request("http://local/api/leads/inbound", { method: "POST" }), "LEAD_WEBHOOK_SECRET");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.status, 503);
  process.env.LEAD_WEBHOOK_SECRET = "lead-secret";
  const bad = requireSharedSecret(new Request("http://local/api/leads/inbound", { method: "POST", headers: { authorization: "Bearer wrong" } }), "LEAD_WEBHOOK_SECRET");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.status, 401);
  const good = requireSharedSecret(new Request("http://local/api/leads/inbound", { method: "POST", headers: { authorization: "Bearer lead-secret" } }), "LEAD_WEBHOOK_SECRET");
  assert.equal(good.ok, true);
  if (prev === undefined) delete process.env.LEAD_WEBHOOK_SECRET;
  else process.env.LEAD_WEBHOOK_SECRET = prev;
});

test("Meta hub challenge and signature verification", () => {
  process.env.META_WEBHOOK_VERIFY_TOKEN = "verify-me";
  process.env.META_APP_SECRET = "app-secret";
  const ok = metaHubChallenge(new URL("http://local/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345"));
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.challenge, "12345");
  const raw = "{\"object\":\"page\"}";
  const sig = "sha256=" + createHmac("sha256", "app-secret").update(raw).digest("hex");
  assert.equal(verifyMetaSignature(raw, sig).ok, true);
  assert.equal(verifyMetaSignature(raw, "sha256=deadbeef").ok, false);
});

test("Exotel, Plivo and ElevenLabs payloads resolve the dialled number", () => {
  const exo = parseCallPayload({ CallSid: "exo1", CallFrom: "09811112222", CallTo: "08011112222", CallStatus: "completed", CallDuration: "42", RecordingUrl: "https://rec/1" });
  assert.equal(exo.provider, "exotel");
  assert.equal(exo.toNumber, "08011112222");
  assert.equal(exo.outcome, "answered");
  const plivo = parseCallPayload({ CallUUID: "pl1", From: "9811112222", To: "8011112222", CallStatus: "no-answer", Duration: "0" });
  assert.equal(plivo.provider, "plivo");
  assert.equal(plivo.outcome, "missed");
  const eleven = parseCallPayload({
    type: "post_call_transcription",
    data: {
      conversation_id: "conv1",
      transcript: [{ role: "agent", message: "Namaste" }],
      analysis: { transcript_summary: "Asked for 22K rate" },
      metadata: { phone_call: { external_number: "9811112222", agent_number: "8011113333" } },
    },
  });
  assert.equal(eleven.provider, "elevenlabs");
  assert.equal(eleven.toNumber, "8011113333");
  assert.equal(eleven.aiHandled, true);
  assert.match(eleven.transcript, /Namaste/);
  assert.equal(dialKey("+91 80111 13333"), "8011113333");
});

test("Lead Ads field_data maps name, phone and PIN", () => {
  const fields = fieldsFromLeadPayload({
    campaign_name: "Gurugram gold",
    field_data: [
      { name: "full_name", values: ["Riya"] },
      { name: "phone_number", values: ["9811122233"] },
      { name: "pincode", values: ["122001"] },
    ],
  });
  assert.equal(fields.name, "Riya");
  assert.equal(fields.phone, "9811122233");
  assert.equal(fields.pincode, "122001");
});

test("WhatsApp Cloud API uses the official text payload", () => {
  const payload = whatsappCloudPayload("9811122233", "Your slip is ready");
  assert.equal(payload.messaging_product, "whatsapp");
  assert.equal(payload.to, "919811122233");
  assert.equal(payload.type, "text");
});

test("offline conversion CSVs and the marketing funnel", () => {
  const rows = [{
    gclid: "Cj0", gbraid: "", wbraid: "", fbclid: "IwAR", phone: "9811122233",
    signedAt: "2026-12-28T10:00:00Z", value: 45000, ticket: "GD-00010", channel: "google_ads",
  }];
  const google = googleConversionCsv(rows);
  assert.match(google, /Google Click ID/);
  assert.match(google, /Cj0/);
  assert.match(google, /INR/);
  const meta = metaConversionCsv([{ ...rows[0], channel: "meta_ads" }]);
  assert.match(meta, /IwAR/);
  assert.equal(metaCapiEvents([{ ...rows[0], channel: "meta_ads" }])[0].event_name, "Purchase");
  const funnel = buildFunnel([
    { channel: "gmb", source: "gmb", answered: true, booked: true, signed: true, payout: 45000, margin: 3000, spend: 900 },
    { channel: "gmb", source: "gmb", answered: false, booked: false, signed: false, payout: 0, margin: 0, spend: 0 },
  ]);
  assert.equal(funnel[0].leads, 2);
  assert.equal(funnel[0].callsAnswered, 1);
  assert.equal(funnel[0].ticketsSigned, 1);
  assert.equal(funnel[0].cpl, 450);
  assert.equal(funnel[0].cpa, 900);
});

test("rates payload includes karat rates and branch details for the calling agent", () => {
  const payload = agentRatesPayload({
    brandName: "Aarvines", legalName: "Aarvines Jewells", phone: "9319955376", marketRate: 7000,
    updatedLabel: "today", rows: [{ karat: 24, fineness: 99.95, perGram: 6800 }, { karat: 22, fineness: 91.6, perGram: 6200 }, { karat: 18, fineness: 75, perGram: 5000 }],
    slabs: [{ from: 0, label: "Under 10 g", pay: 90, perGram: [6800, 6200, 5000] }],
  }, [{ code: "GGN", name: "Gurugram", address: "MG Road", city: "Gurugram", pincode: "122001", phone: "9319955376", hours: "10-7" }]);
  assert.equal(payload.karat_rates.k22, 6200);
  assert.equal(payload.stores[0].hours, "10-7");
  assert.equal(payload.payout_slabs?.[0].label, "Under 10 g");
});
