import assert from "node:assert/strict";
import { test } from "node:test";
import { checkerProblem, defaultLimit, geofenceOk, haversineM, ipAllowed, needsChecker } from "./rbac.ts";

test("default payout limits match the maker-checker matrix", () => {
  assert.equal(defaultLimit("counter", "payout"), 50_000);
  assert.equal(defaultLimit("manager", "payout"), 200_000);
  assert.equal(defaultLimit("area_manager", "payout"), 500_000);
  assert.equal(needsChecker(50_000, 50_000), false);
  assert.equal(needsChecker(50_001, 50_000), true);
});

test("a maker cannot check their own request", () => {
  assert.equal(checkerProblem({ makerId: 1, checkerId: 1, amount: 10, checkerLimit: 100, checkerRole: "manager" }), "The person who asked cannot also approve.");
  assert.equal(checkerProblem({ makerId: 1, checkerId: 2, amount: 300_000, checkerLimit: 200_000, checkerRole: "manager" }), "This amount is above your approval limit.");
  assert.equal(checkerProblem({ makerId: 1, checkerId: 2, amount: 80_000, checkerLimit: 200_000, checkerRole: "manager" }), null);
});

test("empty IP allowlist allows any address, a set list does not", () => {
  assert.equal(ipAllowed("", "1.2.3.4"), true);
  assert.equal(ipAllowed("1.2.3.4, 10.0.0.1", "10.0.0.1"), true);
  assert.equal(ipAllowed("1.2.3.4", "8.8.8.8"), false);
});

test("geofence is skipped when radius is 0 and enforced otherwise", () => {
  assert.equal(geofenceOk({ lat: 28.4, lng: 77.0, radiusM: 0, userLat: null, userLng: null }), true);
  assert.equal(geofenceOk({ lat: 28.4595, lng: 77.0266, radiusM: 500, userLat: 28.4595, userLng: 77.0266 }), true);
  assert.ok(haversineM(28.45, 77.02, 28.55, 77.12) > 500);
  assert.equal(geofenceOk({ lat: 28.45, lng: 77.02, radiusM: 200, userLat: 28.55, userLng: 77.12 }), false);
});
