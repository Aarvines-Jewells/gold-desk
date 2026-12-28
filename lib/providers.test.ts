import assert from "node:assert/strict";
import { test } from "node:test";
import { namesClose, panProviderName, payoutProviderName, pennyDrop, sendPayout, verifyPan } from "./providers.ts";

test("missing API keys select test mode", () => {
  assert.equal(payoutProviderName(), "test");
  assert.equal(panProviderName(), "test");
});

test("test-mode PAN, penny-drop and payout succeed without network keys", async () => {
  const pan = await verifyPan("ABCDE1234F", "Anita Sharma");
  assert.equal(pan.ok, true);
  assert.equal(pan.status, "test");
  const bad = await verifyPan("not-a-pan", "Anita Sharma");
  assert.equal(bad.ok, false);
  const penny = await pennyDrop("12345678901", "HDFC0001234", "Anita Sharma");
  assert.equal(penny.status, "test");
  const paid = await sendPayout({ amount: 1000, mode: "imps", account: "12345678901", ifsc: "HDFC0001234", name: "Anita Sharma", ref: "t1" });
  assert.equal(paid.ok, true);
  assert.ok(paid.utr.startsWith("TEST"));
});

test("holder names match regardless of word order", () => {
  assert.equal(namesClose("Anita Sharma", "Sharma Anita"), true);
  assert.equal(namesClose("Anita Sharma", "Ravi Kumar"), false);
});
