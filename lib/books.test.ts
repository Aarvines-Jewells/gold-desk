import assert from "node:assert/strict";
import { test } from "node:test";
import { allocate, exchangeBill, financialYear, gstOn, invoiceNumber, isGstin } from "./books.ts";

const HR = "06AAACA1234A1Z5", DL = "07AABCB5678B1Z3";

test("exchange invoice from the QA report: 1,50,000 + 3% less old gold 79,316 = 75,184", () => {
  const tax = gstOn(150000, 3, HR, "");
  assert.equal(tax.gst, 4500);
  assert.equal(tax.total, 154500);
  assert.deepEqual([tax.cgst, tax.sgst, tax.igst], [2250, 2250, 0]);
  assert.deepEqual(exchangeBill(tax, 79316), { credit: 79316, payable: 75184 });
});

test("old gold worth more than the new piece only credits the invoice total", () => {
  assert.deepEqual(exchangeBill(gstOn(50000, 3, HR, ""), 79316), { credit: 51500, payable: 0 });
});

test("bullion sale: 3% on the full value, IGST to another state, CGST+SGST in the same state", () => {
  const inter = gstOn(852250.5, 3, HR, DL);
  assert.deepEqual([inter.cgst, inter.sgst, inter.igst, inter.total], [0, 0, 25567.52, 877818.02]);
  const intra = gstOn(100001, 3, HR, HR);
  assert.equal(Math.round((intra.cgst + intra.sgst) * 100), Math.round(intra.gst * 100));
  assert.equal(intra.igst, 0);
});

test("GSTIN pattern", () => {
  assert.ok(isGstin(HR));
  assert.ok(!isGstin("06AAACA1234A1X5"));
  assert.ok(!isGstin("6AAACA1234A1Z5"));
});

test("financial year and invoice numbers", () => {
  assert.equal(financialYear("2026-12-10"), "26-27");
  assert.equal(financialYear("2027-03-31"), "26-27");
  assert.equal(financialYear("2027-04-01"), "27-28");
  assert.equal(invoiceNumber("GD", "26-27", 7), "GD/26-27/0007");
});

test("realised profit is shared by pure gold sent", () => {
  const r = allocate({ saleValue: 300000, charges: 2000, otherCosts: 1000 }, [
    { ticketId: 1, fine: 10, payout: 95000 }, { ticketId: 2, fine: 20, payout: 190000 },
  ]);
  assert.deepEqual(r[0], { ticketId: 1, proceeds: 100000, costs: 1000, payout: 95000, pnl: 4000 });
  assert.deepEqual(r[1], { ticketId: 2, proceeds: 200000, costs: 2000, payout: 190000, pnl: 8000 });
});
