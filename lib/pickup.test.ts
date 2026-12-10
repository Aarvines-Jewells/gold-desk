import test from "node:test";
import assert from "node:assert/strict";
import { commitPickup, planPickups, type PickupStaff, type PickupStore } from "./pickup.ts";

const staff: PickupStaff[] = [
  { id: 1, name: "Asha", storeId: 1, role: "field", duty: "runner", active: true, email: "asha@example.com", phone: "9811111111" },
  { id: 2, name: "Ravi", storeId: 2, role: "manager", duty: "", active: true, email: "ravi@example.com", phone: "9822222222" },
  { id: 3, name: "Owner", storeId: 1, role: "owner", duty: "runner", active: true, email: "o@example.com", phone: "" },
];

const stores: PickupStore[] = [
  { storeId: 1, name: "Gurugram", fineGrams: 40.5, lotIds: [10], looseGrams: 0 },
  { storeId: 2, name: "Noida", fineGrams: 12, lotIds: [], looseGrams: 12 },
  { storeId: 3, name: "Closed day", fineGrams: 0, lotIds: [], looseGrams: 0 },
];

test("the daily pickup visits only stores that have gold and assigns the store runner", () => {
  const jobs = planPickups(stores, staff);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].assigneeName, "Asha");
  assert.equal(jobs[0].lotIds[0], 10);
  assert.equal(jobs[1].assigneeName, "Ravi");
  assert.match(jobs[1].body, /not in a lot/);
  assert.equal(jobs.some((j) => j.storeName === "Closed day"), false);
  // The message is operational. It does not carry a customer identity number.
  for (const j of jobs) assert.doesNotMatch(j.body, /PAN|Aadhaar|account/i);
});

test("running the pickup twice on the same day does not create a second round", () => {
  const jobs = planPickups(stores, staff);
  const first = commitPickup({ ranOn: null, jobs: [] }, "2026-12-10", jobs);
  assert.equal(first.created, 2);
  const second = commitPickup(first.state, "2026-12-10", jobs);
  assert.equal(second.created, 0);
  assert.equal(second.state.jobs.length, 2);
  const nextDay = commitPickup(second.state, "2026-12-11", jobs);
  assert.equal(nextDay.created, 2);
});
