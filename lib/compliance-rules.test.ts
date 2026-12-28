import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_COMPLIANCE, MELT_WAIT_MESSAGE, addDays, addressScore, assessVelocity, custodyWait, hasFuzzyMatch, holdActive, identityMatch, nameScore, needsCustodyHold, type Visit,
} from "./compliance-rules.ts";

const today = "2026-12-17";
const cash = (on: string, amount: number, pieces = 1): Visit => ({ on, cash: amount, pieces, smallPieces: 0, signed: true });

test("a second cash sale inside 30 days blocks cash and needs a review", () => {
  const result = assessVelocity(cash(today, 9500), [cash("2026-12-01", 9500)], DEFAULT_COMPLIANCE, 10000);
  assert.equal(result.blockCash, true);
  assert.equal(result.needsReview, true);
  assert.ok(result.flags.some((f) => f.code === "sales30"));
  assert.ok(result.flags.some((f) => f.code === "nearCap"));
  assert.equal(result.cash30, 19000);
});

test("one cash sale does not flag, and a sale 40 days ago does not count toward 30", () => {
  const first = assessVelocity(cash(today, 5000), [], DEFAULT_COMPLIANCE, 10000);
  assert.equal(first.flags.length, 0);
  assert.equal(first.blockCash, false);
  const old = assessVelocity(cash(today, 5000), [cash("2026-11-01", 9000)], DEFAULT_COMPLIANCE, 10000);
  assert.equal(old.flags.some((f) => f.code === "sales30"), false);
  assert.equal(old.cash7, 5000);
});

test("cash on two days in a week is structuring even when each day is under the cap", () => {
  const result = assessVelocity(cash(today, 4000), [cash("2026-12-14", 4000)], DEFAULT_COMPLIANCE, 10000);
  assert.ok(result.flags.some((f) => f.code === "cashDays"));
  assert.equal(result.cash7, 8000);
});

test("many small pieces are flagged on their own", () => {
  const result = assessVelocity(
    { on: today, cash: 0, pieces: 8, smallPieces: 8, signed: true },
    [],
    DEFAULT_COMPLIANCE,
    10000,
  );
  assert.equal(result.flags[0].code, "smallPieces");
});

test("an unflagged ticket can melt the same day, even if an old wait date is stored", () => {
  const wait = custodyWait({ today, until: "2026-12-24", holdAll: false, flagged: false, overridden: false, alreadyMelted: false });
  assert.equal(wait.blockMelt, false);
  assert.equal(wait.blockLot, false);
  assert.equal(MELT_WAIT_MESSAGE.includes("manager review"), true);
  assert.equal(/flag|stolen|structur/i.test(MELT_WAIT_MESSAGE), false);
});

test("a flagged ticket is blocked until holdDays, and the owner override lifts it", () => {
  const until = addDays(today, DEFAULT_COMPLIANCE.holdDays);
  const held = custodyWait({ today, until, holdAll: false, flagged: true, overridden: false, alreadyMelted: false });
  assert.equal(held.blockMelt, true);
  assert.equal(held.blockLot, true);
  const done = custodyWait({ today: until, until, holdAll: false, flagged: true, overridden: false, alreadyMelted: false });
  assert.equal(done.blockMelt, false);
  assert.equal(done.blockLot, false);
  const lifted = custodyWait({ today, until, holdAll: false, flagged: true, overridden: true, alreadyMelted: false });
  assert.equal(lifted.blockMelt, false);
  assert.equal(lifted.blockLot, false);
});

test("holdAll on blocks an unflagged ticket", () => {
  const wait = custodyWait({ today, until: addDays(today, 7), holdAll: true, flagged: false, overridden: false, alreadyMelted: false });
  assert.equal(wait.blockMelt, true);
  assert.equal(wait.blockLot, true);
});

test("a flag after the gold is melted does not start a wait", () => {
  const wait = custodyWait({ today, until: null, holdAll: false, flagged: true, overridden: false, alreadyMelted: true });
  assert.equal(wait.logAfterMelt, true);
  assert.equal(wait.blockMelt, false);
  assert.equal(wait.blockLot, false);
});

test("staff flags, velocity, a fuzzy match and a police hold each count", () => {
  assert.equal(needsCustodyHold({ staffFlags: [], velocity: false, fuzzy: false, policeHold: false }), false);
  assert.equal(needsCustodyHold({ staffFlags: ["hurry"], velocity: false, fuzzy: false, policeHold: false }), true);
  assert.equal(needsCustodyHold({ staffFlags: [], velocity: true, fuzzy: false, policeHold: false }), true);
  assert.equal(needsCustodyHold({ staffFlags: [], velocity: false, fuzzy: true, policeHold: false }), true);
  assert.equal(needsCustodyHold({ staffFlags: [], velocity: false, fuzzy: false, policeHold: true }), true);
  assert.equal(hasFuzzyMatch(["phone"]), false);
  assert.equal(hasFuzzyMatch(["phone", "pan"]), true);
  assert.equal(hasFuzzyMatch(["name-dob"]), false);
});

test("the holding period is a date, and an override lifts it", () => {
  assert.equal(addDays("2026-12-17", 7), "2026-12-24");
  assert.equal(holdActive("2026-12-17", "2026-12-24", false), true);
  assert.equal(holdActive("2026-12-24", "2026-12-24", false), false);
  assert.equal(holdActive("2026-12-17", "2026-12-24", true), false);
  assert.equal(holdActive("2026-12-17", null, false), false);
});

test("the same person is recognised without the same phone", () => {
  const a = { name: "Anita Sharma", dob: "1990-01-02", idNumber: "DL-1234567", address: "12 Sector 46 Gurugram", photoHash: "abc" };
  assert.deepEqual(identityMatch(a, { phone: "9999900000", idNumber: "dl1234567" }), ["id"]);
  assert.deepEqual(identityMatch(a, { name: "Sharma Anita", dob: "1990-01-02", phone: "8888800000" }), ["name-dob"]);
  assert.ok(identityMatch(a, { address: "Sector 46, 12, Gurugram" }).includes("address"));
  assert.deepEqual(identityMatch(a, { photoHash: "abc", phone: "7777700000" }), ["photo"]);
  assert.deepEqual(identityMatch(a, { name: "Someone Else", dob: "1990-01-02", phone: "8888800000" }), []);
  assert.ok(nameScore("Mrs Anita Sharma", "Anita Sharma") >= 1);
  assert.ok(addressScore("12 sector 46 gurugram", "sector 46 gurugram house 12") >= 0.75);
});
