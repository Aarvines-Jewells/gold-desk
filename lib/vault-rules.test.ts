import assert from "node:assert/strict";
import { test } from "node:test";
import { expiryAlert, policeCertsDue } from "./vault-rules.ts";

test("police verification certificates alert 30 days before expiry", () => {
  assert.equal(expiryAlert("2027-01-10", "2026-12-28"), "soon");
  assert.equal(expiryAlert("2026-12-01", "2026-12-28"), "expired");
  assert.equal(expiryAlert("2027-06-01", "2026-12-28"), null);
  const due = policeCertsDue([
    { kind: "police_verification", expires_on: "2027-01-05" },
    { kind: "kyc", expires_on: "2027-01-05" },
    { kind: "police_verification", expires_on: "2027-08-01" },
  ], "2026-12-28");
  assert.equal(due.length, 1);
});
