import test from "node:test";
import assert from "node:assert/strict";
import {
  balanceSheet, capitalFloatLines, cashVarianceLines, dispatchLines, entryProblem, expenseLines, gstOutput,
  meltVarianceLines, payoutLines, profitAndLoss, purchaseLines, receiptLines, saleLines, trialBalance,
} from "./ledger.ts";

const STORE = 1;
const NAME = "Gurugram";
const BANK = "bank:1";

test("every posting balances", () => {
  const entries = [
    capitalFloatLines(STORE, NAME, 20000),
    purchaseLines(STORE, NAME, 100000, "melted"),
    meltVarianceLines(NAME, 105000, 100000),
    payoutLines(STORE, NAME, 10000, "cash", BANK),
    payoutLines(STORE, NAME, 90000, "bank", BANK),
    dispatchLines(STORE, NAME, [{ stage: "melted", cost: 100000 }]),
    saleLines(STORE, NAME, 110000, 3300, 100000, 0),
    receiptLines(STORE, NAME, BANK, 113300, 0, 0),
    expenseLines(STORE, NAME, "expense:rent", 2000, "bank", BANK),
    cashVarianceLines(STORE, NAME, -50),
  ];
  for (const lines of entries) assert.equal(entryProblem(lines), null);
  assert.equal(entryProblem([{ debit: 10, credit: 0 }, { debit: 0, credit: 9 }]), "Debits 10 do not equal credits 9.");
});

test("profit and the balance sheet for a bought, melted and sold lot", () => {
  // Float 20,000. Buy at 1,00,000 (estimate was 1,05,000). Pay 10,000 cash and 90,000 bank.
  // Sell the lot for 1,10,000 plus 3% GST and collect it. Rent 2,000 from the bank. Cash short 50.
  const lines = [
    ...capitalFloatLines(STORE, NAME, 20000),
    ...purchaseLines(STORE, NAME, 100000, "melted"),
    ...meltVarianceLines(NAME, 105000, 100000),
    ...payoutLines(STORE, NAME, 10000, "cash", BANK),
    ...payoutLines(STORE, NAME, 90000, "bank", BANK),
    ...dispatchLines(STORE, NAME, [{ stage: "melted", cost: 100000 }]),
    ...saleLines(STORE, NAME, 110000, 3300, 100000),
    ...receiptLines(STORE, NAME, BANK, 113300),
    ...expenseLines(STORE, NAME, "expense:rent", 2000, "bank", BANK),
    ...cashVarianceLines(STORE, NAME, -50),
  ];
  const tb = trialBalance(lines);
  assert.equal(tb.balanced, true);
  assert.equal(tb.debit, tb.credit);

  const pnl = profitAndLoss(lines);
  // Sales 1,10,000 + melt variance 5,000 − cost 1,00,000 − melt loss 5,000 − rent 2,000 − cash short 50.
  assert.equal(pnl.profit, 7950);
  assert.equal(pnl.totalIncome, 115000);
  assert.equal(pnl.totalExpense, 107050);
  assert.equal(gstOutput(lines), 3300);

  const bs = balanceSheet(lines);
  assert.equal(bs.balanced, true);
  // Cash 20,000 − 10,000 − 50 = 9,950. Bank −90,000 + 1,13,300 − 2,000 = 21,300. Assets 31,250.
  const cash = bs.assets.find((a) => a.name.includes("Cash"));
  const bank = bs.assets.find((a) => a.name.includes("Bank"));
  assert.equal(cash?.amount, 9950);
  assert.equal(bank?.amount, 21300);
  assert.equal(bs.assetTotal, 31250);
  assert.equal(bs.liabilityTotal, 3300);
  assert.equal(bs.equityTotal, 27950);
});

test("melt variance nets to zero and does not change the trading profit", () => {
  const traded = [
    ...purchaseLines(STORE, NAME, 100000, "melted"),
    ...payoutLines(STORE, NAME, 100000, "bank", BANK),
    ...dispatchLines(STORE, NAME, [{ stage: "melted", cost: 100000 }]),
    ...saleLines(STORE, NAME, 110000, 3300, 100000),
    ...receiptLines(STORE, NAME, BANK, 113300),
  ];
  const withMelt = [...traded, ...meltVarianceLines(NAME, 105000, 100000)];
  assert.equal(profitAndLoss(traded).profit, 10000);
  assert.equal(profitAndLoss(withMelt).profit, 10000);
  assert.equal(entryProblem(meltVarianceLines(NAME, 100000, 100000)), "An entry needs at least two lines.");
});
