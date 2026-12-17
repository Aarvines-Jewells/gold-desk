import test from "node:test";
import assert from "node:assert/strict";
import { audienceRows, channelRoi, personas, type CustomerFact } from "./insights.ts";

const people: CustomerFact[] = [
  { phone: "9811111111", name: "A", visits: 2, value: 250000, items: ["chain"], purities: [91], pincode: "122001", area: "", age: 42, source: "google", reason: "need_cash", consent: true },
  { phone: "9822222222", name: "B", visits: 1, value: 40000, items: ["ring"], purities: [75], pincode: "122001", area: "", age: 28, source: "walk-in", reason: "", consent: false },
];

test("channel ROI and the audience export", () => {
  const [row] = channelRoi([{ channel: "google", leads: 10, won: 2, revenue: 10000, spend: 1000 }]);
  assert.equal(row.cpa, 500);
  assert.equal(row.revenuePerRupee, 10);
  assert.equal(row.conversion, 20);
  const [none] = channelRoi([{ channel: "instagram", leads: 4, won: 0, revenue: 0, spend: 800 }]);
  assert.equal(none.cpa, null);

  const audience = audienceRows(people);
  assert.equal(audience.length, 1);
  assert.equal(audience[0].phone, "9811111111");
  assert.equal("pan" in audience[0], false);
  assert.equal("aadhaar" in audience[0], false);
  assert.deepEqual(Object.keys(audience[0]).sort(), ["name", "phone", "pincode", "source", "value_band"]);
});

test("personas come from the customers on file", () => {
  const found = personas(people);
  assert.ok(found.length >= 2);
  assert.match(found[0].name, /Rs 2 lakh|chain|122001/);
});
