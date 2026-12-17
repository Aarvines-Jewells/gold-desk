import test from "node:test";
import assert from "node:assert/strict";
import { balanceSheet, entryProblem, profitAndLoss, seizureLines, seizureRecoveryLines, seizureReturnLines, trialBalance } from "./ledger.ts";

test("a seizure write-off balances, and returning the gold reverses it", () => {
  const loss = seizureLines(1, "Gurugram", 9500, "melted", "loss");
  const due = seizureLines(1, "Gurugram", 9500, "unmelted", "receivable");
  const back = seizureReturnLines(1, "Gurugram", 9500, "melted", "loss");
  const recovered = seizureRecoveryLines(1, "Gurugram", 4000, "bank:1");
  for (const lines of [loss, due, back, recovered]) assert.equal(entryProblem(lines), null);

  const open = [...loss, ...due];
  const tb = trialBalance(open);
  assert.equal(tb.balanced, true);
  assert.equal(profitAndLoss(open).profit, -9500);
  const bs = balanceSheet(open);
  assert.equal(bs.balanced, true);

  const closed = [...loss, ...back];
  assert.equal(trialBalance(closed).balanced, true);
  assert.equal(profitAndLoss(closed).profit, 0);
  assert.equal(trialBalance([...due, ...recovered]).balanced, true);
});
