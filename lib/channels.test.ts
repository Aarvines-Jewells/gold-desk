import assert from "node:assert/strict";
import { test } from "node:test";
import { channelFromVisit, funnelChannel, mapChannel, readClickIds } from "./channels.ts";

test("explicit channels are stored instead of collapsing Google or Instagram into WhatsApp", () => {
  assert.equal(mapChannel("google_ads"), "google_ads");
  assert.equal(mapChannel("Google Ads"), "google_ads");
  assert.equal(mapChannel("instagram"), "instagram");
  assert.equal(mapChannel("gmb"), "gmb");
  assert.equal(mapChannel("meta_ads"), "meta_ads");
  assert.equal(mapChannel("website"), "website");
  assert.equal(mapChannel("direct_call"), "direct_call");
  assert.equal(mapChannel("walk_in"), "walk_in");
  assert.equal(mapChannel("referral"), "referral");
  assert.equal(mapChannel("whatsapp"), "whatsapp");
  assert.notEqual(mapChannel("google"), "whatsapp");
  assert.notEqual(mapChannel("instagram"), "whatsapp");
});

test("legacy names fold into the funnel buckets", () => {
  assert.equal(funnelChannel("web"), "website");
  assert.equal(funnelChannel("meta"), "meta_ads");
  assert.equal(funnelChannel("telephony"), "direct_call");
  assert.equal(funnelChannel("walkin"), "walk_in");
});

test("click IDs on a website visit pick Google Ads or Meta Ads", () => {
  const google = readClickIds({ gclid: "Cj0TEST", utm_source: "" });
  assert.equal(channelFromVisit(google), "google_ads");
  const meta = readClickIds({ fbclid: "IwARTEST" });
  assert.equal(channelFromVisit(meta), "meta_ads");
  const ig = readClickIds({ fbclid: "IwARTEST", utm_source: "instagram" });
  assert.equal(channelFromVisit(ig), "instagram");
  assert.equal(channelFromVisit(readClickIds({}), ""), "website");
});
