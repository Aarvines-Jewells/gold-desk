import assert from "node:assert/strict";
import { test } from "node:test";
import { entryProblem } from "./ledger.ts";
import { computePayroll, payrollAccrualLines, payrollPayLines, payrollRegisterCsv } from "./payroll.ts";

const base = {
  month: "2026-12-01",
  lwpDays: 0,
  paidLeaveDays: 1,
  presentDays: 22,
  incentives: 1500,
  basic: 20000,
  hra: 8000,
  allowances: 2000,
  pfEmployee: 1800,
  pfEmployer: 1800,
  esicEmployee: 150,
  esicEmployer: 650,
  pt: 200,
  tds: 500,
};

test("full month payroll keeps earnings and subtracts employee statutory dues", () => {
  const p = computePayroll(base);
  assert.equal(p.daysInMonth, 31);
  assert.equal(p.gross, 31500);
  assert.equal(p.net, 31500 - 1800 - 150 - 200 - 500);
  assert.equal(p.salaryExpense, 20000 + 8000 + 2000 + 1800 + 650);
  assert.equal(p.statutory, 1800 + 1800 + 150 + 650 + 200 + 500);
});

test("LWP prorates basic, HRA, allowances and PF/ESIC, and leaves incentives intact", () => {
  const p = computePayroll({ ...base, lwpDays: 3.1 });
  assert.equal(p.lwpDays, 3.1);
  assert.ok(p.basic < 20000);
  assert.equal(p.incentives, 1500);
  assert.ok(p.lwpDeduction > 0);
  assert.ok(p.net < computePayroll(base).net);
});

test("payroll accrual and pay journals balance", () => {
  const p = computePayroll(base);
  assert.equal(entryProblem(payrollAccrualLines(p)), null);
  assert.equal(entryProblem(payrollPayLines(p.net, "bank", "bank:1")), null);
  const debit = payrollAccrualLines(p).reduce((s, l) => s + l.debit, 0);
  const credit = payrollAccrualLines(p).reduce((s, l) => s + l.credit, 0);
  assert.equal(Math.round(debit * 100), Math.round(credit * 100));
});

test("PF ESIC TDS register CSV lists statutory columns", () => {
  const csv = payrollRegisterCsv([{
    name: "Asha", month: "2026-12-01", gross: 31500, lwpDays: 0,
    pfEmployee: 1800, pfEmployer: 1800, esicEmployee: 150, esicEmployer: 650, pt: 200, tds: 500, net: 28850,
  }]);
  assert.match(csv, /PF employee/);
  assert.match(csv, /"Asha"/);
});
