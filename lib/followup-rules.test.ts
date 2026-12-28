import assert from "node:assert/strict";
import { test } from "node:test";
import { followupDue, quoteLooksUnbooked, reviewBody } from "./followup-rules.ts";

test("follow-up delay and quote detection", () => {
  const created = new Date("2026-12-28T10:00:00Z");
  assert.equal(followupDue(created, 2, new Date("2026-12-28T11:00:00Z")), false);
  assert.equal(followupDue(created, 2, new Date("2026-12-28T12:00:00Z")), true);
  assert.equal(quoteLooksUnbooked({ status: "new", notes: "asked rate", booked: false }), true);
  assert.equal(quoteLooksUnbooked({ status: "booked", notes: "rate", booked: true }), false);
  assert.match(reviewBody("Please review", "https://g.page/r/x"), /g.page/);
});
