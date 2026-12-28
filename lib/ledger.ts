/** Double-entry rules for the cash-for-gold books. Pure functions: no database. */

export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";

export type Line = {
  key: string;
  code: string;
  name: string;
  type: AccountType;
  debit: number;
  credit: number;
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function entryProblem(lines: { debit: number; credit: number }[]): string | null {
  if (lines.length < 2) return "An entry needs at least two lines.";
  for (const l of lines) {
    if (!(l.debit >= 0) || !(l.credit >= 0)) return "A line cannot be negative.";
    if (l.debit > 0 && l.credit > 0) return "A line is either a debit or a credit.";
    if (l.debit === 0 && l.credit === 0) return "A line cannot be zero.";
  }
  const d = r2(lines.reduce((s, l) => s + l.debit, 0));
  const c = r2(lines.reduce((s, l) => s + l.credit, 0));
  if (d !== c) return `Debits ${d} do not equal credits ${c}.`;
  if (!(d > 0)) return "An entry cannot be zero.";
  return null;
}

/** Stable chart-of-accounts identity for a system key. */
export function accountSpec(key: string, storeName = ""): { key: string; code: string; name: string; type: AccountType } {
  const store = storeName ? ` — ${storeName}` : "";
  if (key === "cash:hq") return { key, code: "1000", name: "HQ treasury cash", type: "asset" };
  if (key.startsWith("cash:")) return { key, code: "1000", name: `Cash in hand${store}`, type: "asset" };
  if (key.startsWith("cash_transit:")) return { key, code: "1010", name: `Cash in transit${store}`, type: "asset" };
  if (key.startsWith("bank:")) return { key, code: "1100", name: `Bank${store}`, type: "asset" };
  if (key.startsWith("gold_unmelted:")) return { key, code: "1200", name: `Gold in hand, not melted${store}`, type: "asset" };
  if (key.startsWith("gold_melted:")) return { key, code: "1210", name: `Gold in hand, melted${store}`, type: "asset" };
  if (key.startsWith("gold_transit:")) return { key, code: "1220", name: `Gold with the runner or refiner${store}`, type: "asset" };
  if (key.startsWith("gold_ib_transit:")) return { key, code: "1230", name: `Gold in inter-branch transit${store}`, type: "asset" };
  if (key.startsWith("receivable:")) return { key, code: "1300", name: `Refiner and dealer receivables${store}`, type: "asset" };
  if (key === "tds") return { key, code: "1310", name: "TDS receivable", type: "asset" };
  if (key === "tcs") return { key, code: "1320", name: "TCS (confirm with CA)", type: "asset" };
  if (key.startsWith("payable:")) return { key, code: "2100", name: `Customer payouts payable${store}`, type: "liability" };
  if (key === "exchange") return { key, code: "2110", name: "Exchange clearing", type: "liability" };
  if (key === "gst") return { key, code: "2200", name: "GST output", type: "liability" };
  if (key === "tds_payable") return { key, code: "2210", name: "TDS payable", type: "liability" };
  if (key === "input_gst") return { key, code: "1400", name: "Input GST (ITC)", type: "asset" };
  if (key === "salary_payable") return { key, code: "2300", name: "Salary payable", type: "liability" };
  if (key === "statutory_payable") return { key, code: "2310", name: "PF-ESIC-TDS payable", type: "liability" };
  if (key === "vendor_payable") return { key, code: "2400", name: "Vendor bills payable", type: "liability" };
  if (key === "salary_expense") return { key, code: "5600", name: "Salary expense", type: "expense" };
  if (key === "incentives_expense") return { key, code: "5610", name: "Incentives expense", type: "expense" };
  if (key === "capital") return { key, code: "3000", name: "Capital", type: "equity" };
  if (key === "sales") return { key, code: "4000", name: "Bullion sales", type: "income" };
  if (key === "exchange_sales") return { key, code: "4010", name: "Jewellery exchange sales", type: "income" };
  if (key === "melt_variance") return { key, code: "4100", name: "Melt variance (estimate above payout)", type: "income" };
  if (key === "cash_over") return { key, code: "4200", name: "Cash over", type: "income" };
  if (key === "cogs") return { key, code: "5000", name: "Cost of gold sold", type: "expense" };
  if (key === "melt_loss") return { key, code: "5100", name: "Melt loss (estimate above payout)", type: "expense" };
  if (key === "refining") return { key, code: "5200", name: "Refining and assay charges", type: "expense" };
  if (key === "cash_short") return { key, code: "5400", name: "Cash short", type: "expense" };
  if (key === "seized_loss") return { key, code: "5500", name: "Gold seized by police", type: "expense" };
  if (key.startsWith("seller_due:")) return { key, code: "1350", name: `Due from seller after seizure${store}`, type: "asset" };
  if (key.startsWith("expense:")) {
    const cat = key.slice("expense:".length).replace(/_/g, " ");
    return { key, code: "5300", name: `Expense: ${cat}`, type: "expense" };
  }
  return { key, code: "9900", name: key, type: "expense" };
}

const line = (key: string, storeName: string, debit: number, credit: number): Line => {
  const spec = accountSpec(key, storeName);
  return { ...spec, debit: r2(debit), credit: r2(credit) };
};

const storeKey = (prefix: string, storeId: number) => `${prefix}:${storeId}`;

export const cashKey = (storeId: number) => storeKey("cash", storeId);
export const hqCashKey = () => "cash:hq";
export const cashTransitKey = (storeId: number) => storeKey("cash_transit", storeId);
export const goldIbTransitKey = (storeId: number) => storeKey("gold_ib_transit", storeId);
export const payableKey = (storeId: number) => storeKey("payable", storeId);
export const goldKey = (storeId: number, stage: "melted" | "unmelted" | "transit") =>
  storeKey(stage === "transit" ? "gold_transit" : stage === "melted" ? "gold_melted" : "gold_unmelted", storeId);
export const receivableKey = (storeId: number) => storeKey("receivable", storeId);

/** Owner's float or the cash counted the first time a store opens. */
export function capitalFloatLines(storeId: number, storeName: string, amount: number): Line[] {
  return [line(cashKey(storeId), storeName, amount, 0), line("capital", "", 0, amount)];
}

/** Historical payouts already left the drawer before the ledger started. Brings that cash account back to zero. */
export function openingPlugLines(storeId: number, storeName: string, cashCredit: number, bankCredit: number, bankKey: string): Line[] {
  const lines: Line[] = [];
  if (cashCredit > 0) lines.push(line(cashKey(storeId), storeName, cashCredit, 0));
  if (bankCredit > 0) lines.push(line(bankKey, storeName, bankCredit, 0));
  const total = r2(cashCredit + bankCredit);
  if (total > 0) lines.push(line("capital", "", 0, total));
  return lines;
}

export function purchaseLines(storeId: number, storeName: string, amount: number, stage: "melted" | "unmelted"): Line[] {
  return [line(goldKey(storeId, stage), storeName, amount, 0), line(payableKey(storeId), storeName, 0, amount)];
}

/**
 * The rupee gap between the signed estimate and the final payout.
 * Payout is on the melt weight, so this pair is informational and nets to zero on the profit.
 * A negative drop (melt paid more than the estimate) reverses the pair.
 */
export function meltVarianceLines(storeName: string, estimate: number, finalPayout: number): Line[] {
  const drop = r2(estimate - finalPayout);
  if (drop === 0) return [];
  const amount = Math.abs(drop);
  return drop > 0
    ? [line("melt_loss", storeName, amount, 0), line("melt_variance", storeName, 0, amount)]
    : [line("melt_variance", storeName, amount, 0), line("melt_loss", storeName, 0, amount)];
}

export function payoutLines(storeId: number, storeName: string, amount: number, mode: "cash" | "bank" | "exchange", bankAccountKey: string): Line[] {
  const creditKey = mode === "cash" ? cashKey(storeId) : mode === "exchange" ? "exchange" : bankAccountKey;
  return [line(payableKey(storeId), storeName, amount, 0), line(creditKey, storeName, 0, amount)];
}

export function dispatchLines(
  storeId: number,
  storeName: string,
  parts: { stage: "melted" | "unmelted"; cost: number }[],
): Line[] {
  const cost = r2(parts.reduce((s, p) => s + p.cost, 0));
  const lines = [line(goldKey(storeId, "transit"), storeName, cost, 0)];
  for (const p of parts) {
    if (p.cost > 0) lines.push(line(goldKey(storeId, p.stage), storeName, 0, p.cost));
  }
  return lines;
}

/** Sale of melted gold: GST on the full value, inventory leaves at cost. */
export function saleLines(storeId: number, storeName: string, taxable: number, gst: number, cost: number, charges = 0): Line[] {
  const lines: Line[] = [
    line(receivableKey(storeId), storeName, r2(taxable + gst), 0),
    line("sales", storeName, 0, taxable),
  ];
  if (gst > 0) lines.push(line("gst", storeName, 0, gst));
  if (cost > 0) lines.push(line("cogs", storeName, cost, 0), line(goldKey(storeId, "transit"), storeName, 0, cost));
  if (charges > 0) lines.push(line("refining", storeName, charges, 0), line(receivableKey(storeId), storeName, 0, charges));
  return lines;
}

/** Money in from the refiner. TDS withheld is a receivable until the CA claims it. TCS is stored for the CA to confirm. */
export function receiptLines(storeId: number, storeName: string, bankAccountKey: string, received: number, tds = 0, tcs = 0): Line[] {
  const lines: Line[] = [];
  if (received > 0) lines.push(line(bankAccountKey, storeName, received, 0));
  if (tds > 0) lines.push(line("tds", "", tds, 0));
  if (tcs > 0) lines.push(line("tcs", "", tcs, 0));
  lines.push(line(receivableKey(storeId), storeName, 0, r2(received + tds + tcs)));
  return lines;
}

/** Refiner deducted this from what they owe. */
export function refiningLines(storeId: number, storeName: string, charges: number): Line[] {
  return [line("refining", storeName, charges, 0), line(receivableKey(storeId), storeName, 0, charges)];
}

export function expenseLines(storeId: number, storeName: string, categoryKey: string, amount: number, mode: "cash" | "bank", bankAccountKey: string): Line[] {
  const credit = mode === "cash" ? cashKey(storeId) : bankAccountKey;
  return [line(categoryKey, storeName, amount, 0), line(credit, storeName, 0, amount)];
}

/**
 * Police took gold that was still ours. Loss books it as an expense. Receivable books it as money
 * the seller may have to repay. Either way stock goes down and the entry balances.
 */
export function seizureLines(
  storeId: number,
  storeName: string,
  cost: number,
  stage: "melted" | "unmelted" | "transit",
  treatment: "loss" | "receivable",
): Line[] {
  const debitKey = treatment === "loss" ? "seized_loss" : `seller_due:${storeId}`;
  return [line(debitKey, storeName, cost, 0), line(goldKey(storeId, stage), storeName, 0, cost)];
}

/** Money later recovered from the seller. */
export function seizureRecoveryLines(storeId: number, storeName: string, amount: number, bankAccountKey: string): Line[] {
  return [line(bankAccountKey, storeName, amount, 0), line(`seller_due:${storeId}`, storeName, 0, amount)];
}

/** The gold came back. Reverses the write-off. */
export function seizureReturnLines(
  storeId: number,
  storeName: string,
  cost: number,
  stage: "melted" | "unmelted" | "transit",
  treatment: "loss" | "receivable",
): Line[] {
  return seizureLines(storeId, storeName, cost, stage, treatment).map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}

/** HQ sends cash to a branch drawer. */
export function topupLines(storeId: number, storeName: string, amount: number): Line[] {
  return [line(cashKey(storeId), storeName, amount, 0), line(hqCashKey(), "", 0, amount)];
}

/** Cash leaves the sending store and sits in transit until the destination counts it. */
export function cashDispatchLines(fromId: number, fromName: string, amount: number): Line[] {
  return [line(cashTransitKey(fromId), fromName, amount, 0), line(cashKey(fromId), fromName, 0, amount)];
}

export function cashReceiptLines(fromId: number, fromName: string, toId: number, toName: string, amount: number): Line[] {
  return [line(cashKey(toId), toName, amount, 0), line(cashTransitKey(fromId), fromName, 0, amount)];
}

export function goldDispatchLines(fromId: number, fromName: string, cost: number, stage: "melted" | "unmelted"): Line[] {
  return [line(goldIbTransitKey(fromId), fromName, cost, 0), line(goldKey(fromId, stage), fromName, 0, cost)];
}

export function goldReceiptLines(fromId: number, fromName: string, toId: number, toName: string, cost: number, stage: "melted" | "unmelted"): Line[] {
  return [line(goldKey(toId, stage), toName, cost, 0), line(goldIbTransitKey(fromId), fromName, 0, cost)];
}

/** counted − expected. Extra cash is a credit to cash over; a shortfall is an expense. */
export function cashVarianceLines(storeId: number, storeName: string, countedMinusExpected: number): Line[] {
  const amount = r2(Math.abs(countedMinusExpected));
  if (amount === 0) return [];
  return countedMinusExpected > 0
    ? [line(cashKey(storeId), storeName, amount, 0), line("cash_over", storeName, 0, amount)]
    : [line("cash_short", storeName, amount, 0), line(cashKey(storeId), storeName, 0, amount)];
}

export type TrialRow = {
  key: string; code: string; name: string; type: AccountType;
  debit: number; credit: number;
};

export function trialBalance(lines: Line[]): { rows: TrialRow[]; debit: number; credit: number; balanced: boolean } {
  const map = new Map<string, TrialRow>();
  for (const l of lines) {
    const row = map.get(l.key) ?? { key: l.key, code: l.code, name: l.name, type: l.type, debit: 0, credit: 0 };
    row.debit = r2(row.debit + l.debit);
    row.credit = r2(row.credit + l.credit);
    map.set(l.key, row);
  }
  const rows = [...map.values()].map((r) => {
    const net = r2(r.debit - r.credit);
    return { ...r, debit: net > 0 ? net : 0, credit: net < 0 ? r2(-net) : 0 };
  }).sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
  const debit = r2(rows.reduce((s, r) => s + r.debit, 0));
  const credit = r2(rows.reduce((s, r) => s + r.credit, 0));
  return { rows, debit, credit, balanced: debit === credit };
}

export type Pnl = {
  income: { name: string; amount: number }[];
  expense: { name: string; amount: number }[];
  totalIncome: number;
  totalExpense: number;
  profit: number;
};

export function profitAndLoss(lines: Line[]): Pnl {
  const tb = trialBalance(lines).rows;
  const income = tb.filter((r) => r.type === "income" && r2(r.credit - r.debit) !== 0).map((r) => ({ name: r.name, amount: r2(r.credit - r.debit) }));
  const expense = tb.filter((r) => r.type === "expense" && r2(r.debit - r.credit) !== 0).map((r) => ({ name: r.name, amount: r2(r.debit - r.credit) }));
  const totalIncome = r2(income.reduce((s, r) => s + r.amount, 0));
  const totalExpense = r2(expense.reduce((s, r) => s + r.amount, 0));
  return { income, expense, totalIncome, totalExpense, profit: r2(totalIncome - totalExpense) };
}

export type BalanceSheet = {
  assets: { name: string; amount: number }[];
  liabilities: { name: string; amount: number }[];
  equity: { name: string; amount: number }[];
  assetTotal: number;
  liabilityTotal: number;
  equityTotal: number;
  balanced: boolean;
};

export function balanceSheet(lines: Line[]): BalanceSheet {
  const pnl = profitAndLoss(lines);
  const tb = trialBalance(lines).rows;
  const assets = tb.filter((r) => r.type === "asset").map((r) => ({ name: r.name, amount: r2(r.debit - r.credit) })).filter((r) => r.amount !== 0);
  const liabilities = tb.filter((r) => r.type === "liability").map((r) => ({ name: r.name, amount: r2(r.credit - r.debit) })).filter((r) => r.amount !== 0);
  const equity = tb.filter((r) => r.type === "equity").map((r) => ({ name: r.name, amount: r2(r.credit - r.debit) })).filter((r) => r.amount !== 0);
  if (pnl.profit !== 0) equity.push({ name: pnl.profit >= 0 ? "Profit for the period" : "Loss for the period", amount: pnl.profit });
  const assetTotal = r2(assets.reduce((s, r) => s + r.amount, 0));
  const liabilityTotal = r2(liabilities.reduce((s, r) => s + r.amount, 0));
  const equityTotal = r2(equity.reduce((s, r) => s + r.amount, 0));
  return {
    assets, liabilities, equity, assetTotal, liabilityTotal, equityTotal,
    balanced: assetTotal === r2(liabilityTotal + equityTotal),
  };
}

/** GST collected on sales in these lines (output tax). Purchases from individuals are not in this figure. */
export function gstOutput(lines: Line[]): number {
  return r2(lines.filter((l) => l.key === "gst").reduce((s, l) => s + l.credit - l.debit, 0));
}
