import assert from "node:assert/strict";
import { test } from "node:test";
import { funnelRows, googleConversionCsv, hashPhoneForMeta, metaCapiEvents, metaConversionCsv, type ConversionRow } from "./conversions.ts";
import { channelRoi } from "./insights.ts";

const rows: ConversionRow[] = [
  {
    gclid: "Cj0TEST", gbraid: "", wbraid: "", fbclid: "", phone: "9811122334",
    conversionName: "Gold sale signed", conversionTime: "2026-12-28 10:00:00", conversionValue: 125000,
    currency: "INR", channel: "google_ads", ticketNumber: "GD-00010",
  },
  {
    gclid: "", gbraid: "", wbraid: "", fbclid: "IwARTEST", phone: "9811122335",
    conversionName: "Purchase", conversionTime: "2026-12-28T10:00:00.000Z", conversionValue: 88000,
    currency: "INR", channel: "meta_ads", ticketNumber: "GD-00011",
  },
];

test("Google Ads CSV uses Google Click ID, conversion name, time and INR value", () => {
  const csv = googleConversionCsv(rows);
  assert.match(csv, /Google Click ID/);
  assert.match(csv, /Cj0TEST/);
  assert.match(csv, /Gold sale signed/);
  assert.match(csv, /125000/);
  assert.match(csv, /INR/);
  assert.equal(csv.includes("IwARTEST"), false);
});

test("Meta CSV and CAPI payload hash the phone", () => {
  const csv = metaConversionCsv(rows);
  assert.match(csv, /IwARTEST/);
  assert.match(csv, /Purchase/);
  const events = metaCapiEvents(rows, 1_700_000_000);
  assert.ok(events.length >= 1);
  assert.equal(events[0].event_name, "Purchase");
  assert.equal(events[0].custom_data.currency, "INR");
  assert.equal(hashPhoneForMeta("9811122334").length, 64);
});

test("funnel cost per lead and cost per signed ticket", () => {
  const [row] = funnelRows([{
    channel: "google_ads", leads: 10, callsAnswered: 6, visitsBooked: 3, ticketsSigned: 2,
    payout: 200000, margin: 20000, spend: 4000,
  }]);
  assert.equal(row.cpl, 400);
  assert.equal(row.cpa, 2000);
  assert.equal(row.conversion, 20);
  const [unspent] = funnelRows([{
    channel: "gmb", leads: 4, callsAnswered: 1, visitsBooked: 0, ticketsSigned: 0,
    payout: 0, margin: 0, spend: 0,
  }]);
  assert.equal(unspent.cpl, null);
  const [legacy] = channelRoi([{ channel: "google", leads: 10, won: 2, revenue: 10000, spend: 1000 }]);
  assert.equal(legacy.cpa, 500);
});
