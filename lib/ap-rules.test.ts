import assert from "node:assert/strict";
import { test } from "node:test";
import { agingBucket, agingTotals, billTax, itcCsv, vendorAccrualLines, vendorPayLines } from "./ap-rules.ts";
import { entryProblem } from "./ledger.ts";

const HR = "06AAACA1234A1Z5";
const DL = "07AABCB5678B1Z3";

test("same-state vendor bill splits CGST/SGST and withholds TDS from taxable", () => {
  const tax = billTax({ taxable: 10000, gstRate: 18, buyerGstin: HR, vendorGstin: HR, tdsRate: 10 });
  assert.equal(tax.cgst, 900);
  assert.equal(tax.sgst, 900);
  assert.equal(tax.igst, 0);
  assert.equal(tax.tds, 1000);
  assert.equal(tax.netPayable, 10800);
});

test("inter-state vendor bill uses IGST", () => {
  const tax = billTax({ taxable: 10000, gstRate: 18, buyerGstin: HR, vendorGstin: DL, tdsRate: 1 });
  assert.equal(tax.igst, 1800);
  assert.equal(tax.cgst, 0);
  assert.equal(tax.tds, 100);
  assert.equal(tax.netPayable, 11700);
});

test("vendor accrual and payment journals balance", () => {
  const tax = billTax({ taxable: 10000, gstRate: 18, buyerGstin: HR, vendorGstin: HR, tdsRate: 10 });
  const accrual = vendorAccrualLines({
    expenseKey: "expense:rent", taxable: tax.taxable, cgst: tax.cgst, sgst: tax.sgst, igst: tax.igst, tds: tax.tds, netPayable: tax.netPayable,
  });
  assert.equal(entryProblem(accrual), null);
  assert.equal(entryProblem(vendorPayLines(tax.netPayable, "bank", "bank:1")), null);
});

test("AP aging buckets unpaid approved bills", () => {
  assert.equal(agingBucket("2026-12-28", "2026-12-28"), "due");
  assert.equal(agingBucket("2026-12-20", "2026-12-28"), "0-15");
  assert.equal(agingBucket("2026-12-05", "2026-12-28"), "16-30");
  assert.equal(agingBucket("2026-11-01", "2026-12-28"), "30+");
  const totals = agingTotals([
    { due_on: "2026-12-30", net_payable: 100, status: "approved" },
    { due_on: "2026-12-20", net_payable: 200, status: "approved" },
    { due_on: "2026-11-01", net_payable: 300, status: "paid" },
  ], "2026-12-28");
  assert.equal(totals.due, 100);
  assert.equal(totals["0-15"], 200);
  assert.equal(totals["30+"], 0);
});

test("ITC CSV carries GSTIN and tax split for GSTR-2B", () => {
  const csv = itcCsv([{
    invoice_no: "INV-1", invoice_on: "2026-12-01", vendor: "Landlord", gstin: HR,
    taxable: 10000, cgst: 900, sgst: 900, igst: 0, tds: 1000, net_payable: 10800,
  }]);
  assert.match(csv, /CGST/);
  assert.match(csv, /INV-1/);
});
