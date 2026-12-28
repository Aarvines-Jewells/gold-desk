import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import {
  checkSharedSecret, metaChallenge, verifyElevenLabsSignature, verifyMetaSignature,
} from "./webhook-auth.ts";

test("shared secrets reject a missing env var with 503 and a mismatch with 401", () => {
  const prev = process.env.LEAD_WEBHOOK_SECRET;
  delete process.env.LEAD_WEBHOOK_SECRET;
  const missing = checkSharedSecret(new Request("http://local/api", { method: "POST" }), "LEAD_WEBHOOK_SECRET");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.status, 503);

  process.env.LEAD_WEBHOOK_SECRET = "test-lead-secret";
  const bad = checkSharedSecret(new Request("http://local/api", { method: "POST", headers: { authorization: "Bearer wrong" } }), "LEAD_WEBHOOK_SECRET");
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.status, 401);

  const good = checkSharedSecret(new Request("http://local/api", { method: "POST", headers: { authorization: "Bearer test-lead-secret" } }), "LEAD_WEBHOOK_SECRET");
  assert.equal(good.ok, true);
  if (prev === undefined) delete process.env.LEAD_WEBHOOK_SECRET;
  else process.env.LEAD_WEBHOOK_SECRET = prev;
});

test("Meta hub challenge and X-Hub-Signature-256", () => {
  const url = new URL("http://local/api/webhooks/meta?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345");
  const ok = metaChallenge(url, "verify-me");
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.challenge, "12345");
  const bad = metaChallenge(url, "other");
  assert.equal(bad.ok, false);

  const body = "{\"object\":\"page\"}";
  const sig = "sha256=" + createHmac("sha256", "app-secret").update(body).digest("hex");
  assert.equal(verifyMetaSignature(body, sig, "app-secret"), true);
  assert.equal(verifyMetaSignature(body, sig, "wrong"), false);
  assert.equal(verifyMetaSignature(body, null, "app-secret"), false);
});

test("ElevenLabs HMAC signature", () => {
  const body = "{\"type\":\"post_call_transcription\"}";
  const ts = 1_700_000_000;
  const v0 = createHmac("sha256", "el-secret").update(`${ts}.${body}`).digest("hex");
  assert.equal(verifyElevenLabsSignature(body, `t=${ts},v0=${v0}`, "el-secret", ts), true);
  assert.equal(verifyElevenLabsSignature(body, `t=${ts},v0=${v0}`, "nope", ts), false);
});
