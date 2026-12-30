import assert from "node:assert/strict";
import { test } from "node:test";
import { ticketJourney } from "./ticket-journey.ts";

const base = { kycDone: false, itemCount: 0, estimateAccepted: false, meltCount: 0, paid: 0, total: null as number | null, ticketId: 7 };

test("a new ticket starts at customer and KYC", () => {
  const j = ticketJourney({ ...base, status: "new" });
  assert.equal(j.current, 1);
  assert.deepEqual(j.completed, []);
  assert.match(j.nextAction?.label ?? "", /customer/i);
});

test("a draft without KYC stays on step 1", () => {
  const j = ticketJourney({ ...base, status: "draft" });
  assert.equal(j.current, 1);
  assert.equal(j.nextAction?.href, "/app/tickets/7#kyc");
});

test("KYC done with no items moves to XRF and quote", () => {
  const j = ticketJourney({ ...base, status: "draft", kycDone: true });
  assert.equal(j.current, 2);
  assert.deepEqual(j.completed, [1]);
  assert.equal(j.nextAction?.href, "/app/tickets/7#items");
});

test("quoted items wait for consent and melt", () => {
  const j = ticketJourney({ ...base, status: "draft", kycDone: true, itemCount: 2 });
  assert.equal(j.current, 2);
  assert.equal(j.nextAction?.href, "/app/tickets/7#consent");
});

test("an accepted estimate waits for the melt result", () => {
  const j = ticketJourney({ ...base, status: "melting", kycDone: true, itemCount: 2, estimateAccepted: true });
  assert.equal(j.current, 3);
  assert.deepEqual(j.completed, [1, 2]);
  assert.equal(j.nextAction?.href, "/app/tickets/7#melt");
});

test("a melt result asks the customer to sign", () => {
  const j = ticketJourney({ ...base, status: "melting", kycDone: true, itemCount: 2, estimateAccepted: true, meltCount: 1 });
  assert.equal(j.current, 4);
  assert.equal(j.nextAction?.href, "/app/tickets/7#sign");
});

test("a signed unpaid ticket asks for payout", () => {
  const j = ticketJourney({ ...base, status: "signed", kycDone: true, itemCount: 2, estimateAccepted: true, meltCount: 1, total: 10000, paid: 0 });
  assert.equal(j.current, 4);
  assert.deepEqual(j.completed, [1, 2, 3]);
  assert.equal(j.nextAction?.href, "/app/tickets/7#payout");
});

test("a paid ticket finishes on slip and custody", () => {
  const j = ticketJourney({ ...base, status: "signed", kycDone: true, itemCount: 2, estimateAccepted: true, meltCount: 1, total: 10000, paid: 10000 });
  assert.equal(j.current, 5);
  assert.deepEqual(j.completed, [1, 2, 3, 4, 5]);
  assert.equal(j.nextAction?.href, "/app/tickets/7/slip");
});

test("declined and void tickets close the journey", () => {
  assert.equal(ticketJourney({ ...base, status: "declined", kycDone: true }).closed, true);
  assert.equal(ticketJourney({ ...base, status: "void" }).nextAction, null);
});
