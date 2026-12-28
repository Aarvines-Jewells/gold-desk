import assert from "node:assert/strict";
import { test } from "node:test";
import { generateTotpSecret, totp, verifyTotp } from "./totp.ts";

test("TOTP verifies the current code and rejects a wrong one", () => {
  const secret = generateTotpSecret();
  const now = Date.now();
  const code = totp(secret, now);
  assert.equal(code.length, 6);
  assert.equal(verifyTotp(secret, code, now), true);
  assert.equal(verifyTotp(secret, "000000", now), false);
});
