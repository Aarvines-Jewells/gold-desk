import test from "node:test";
import assert from "node:assert/strict";
import { matchBankRows, parseBankCsv } from "./bankcsv.ts";

test("a bank CSV matches UTRs and flags a different amount", () => {
  const csv = "Date,Narration,Debit,Credit,UTR\n10-12-2026,NEFT from refiner,,113300.00,HDFC123456\n10-12-2026,IMPS payout,90000,,IMPS999888\n";
  const rows = parseBankCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].amount, 113300);
  assert.equal(rows[1].amount, -90000);
  const matched = matchBankRows(rows, [
    { utr: "HDFC123456", amount: 113300 },
    { utr: "IMPS999888", amount: 80000 },
  ]);
  assert.equal(matched[0].status, "matched");
  assert.equal(matched[1].status, "amount_differs");
});
