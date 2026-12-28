import assert from "node:assert/strict";
import { test } from "node:test";
import { daysInclusive, leaveDaysInMonth, leaveProblem, overlapDays } from "./leave-rules.ts";

test("leave range counts inclusive days and rejects inverted dates", () => {
  assert.equal(daysInclusive("2026-12-01", "2026-12-03"), 3);
  assert.equal(leaveProblem({ kind: "CL", fromOn: "2026-12-03", toOn: "2026-12-01", reason: "family" }), "The last day cannot be before the first day.");
  assert.equal(leaveProblem({ kind: "XX", fromOn: "2026-12-01", toOn: "2026-12-01", reason: "family" }), "Choose CL, SL, EL or LWP.");
});

test("approved leave overlapping a month feeds paid and LWP counts", () => {
  const counts = leaveDaysInMonth([
    { kind: "CL", from_on: "2026-11-30", to_on: "2026-12-02", status: "approved" },
    { kind: "LWP", from_on: "2026-12-10", to_on: "2026-12-11", status: "approved" },
    { kind: "SL", from_on: "2026-12-15", to_on: "2026-12-15", status: "pending" },
  ], "2026-12-01");
  assert.equal(counts.byKind.CL, 2);
  assert.equal(counts.lwp, 2);
  assert.equal(counts.paid, 2);
  assert.equal(overlapDays("2026-12-10", "2026-12-11", "2026-12-01", "2026-12-31"), 2);
});
