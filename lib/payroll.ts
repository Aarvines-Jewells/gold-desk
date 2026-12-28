/** Monthly payroll maths and salary journals. Pure: no database. */

import { monthBounds } from "./leave-rules.ts";
import { entryProblem, type Line } from "./ledger.ts";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type SalaryStructure = {
  basic: number;
  hra: number;
  allowances: number;
  pfEmployee: number;
  pfEmployer: number;
  esicEmployee: number;
  esicEmployer: number;
  pt: number;
  tds: number;
};

export type PayrollInput = SalaryStructure & {
  month: string;
  lwpDays: number;
  paidLeaveDays: number;
  presentDays: number;
  incentives: number;
};

export type PayrollResult = {
  daysInMonth: number;
  lwpDays: number;
  paidLeaveDays: number;
  presentDays: number;
  basic: number;
  hra: number;
  allowances: number;
  incentives: number;
  lwpDeduction: number;
  pfEmployee: number;
  pfEmployer: number;
  esicEmployee: number;
  esicEmployer: number;
  pt: number;
  tds: number;
  gross: number;
  net: number;
  salaryExpense: number;
  statutory: number;
};

export function computePayroll(input: PayrollInput): PayrollResult {
  const { days } = monthBounds(input.month);
  const lwpDays = Math.max(0, Math.min(days, input.lwpDays));
  const factor = days > 0 ? (days - lwpDays) / days : 0;
  const basic = r2(input.basic * factor);
  const hra = r2(input.hra * factor);
  const allowances = r2(input.allowances * factor);
  const incentives = r2(Math.max(0, input.incentives));
  const earned = r2(basic + hra + allowances);
  const full = r2(input.basic + input.hra + input.allowances);
  const lwpDeduction = r2(full - earned);
  const pfEmployee = r2(input.pfEmployee * factor);
  const pfEmployer = r2(input.pfEmployer * factor);
  const esicEmployee = r2(input.esicEmployee * factor);
  const esicEmployer = r2(input.esicEmployer * factor);
  const pt = r2(input.pt);
  const tds = r2(input.tds);
  const gross = r2(earned + incentives);
  const net = r2(gross - pfEmployee - esicEmployee - pt - tds);
  const salaryExpense = r2(earned + pfEmployer + esicEmployer);
  const statutory = r2(pfEmployee + pfEmployer + esicEmployee + esicEmployer + pt + tds);
  return {
    daysInMonth: days,
    lwpDays,
    paidLeaveDays: input.paidLeaveDays,
    presentDays: input.presentDays,
    basic, hra, allowances, incentives, lwpDeduction,
    pfEmployee, pfEmployer, esicEmployee, esicEmployer, pt, tds,
    gross, net: Math.max(0, net), salaryExpense, statutory,
  };
}

const line = (key: string, code: string, name: string, type: Line["type"], debit: number, credit: number): Line => ({
  key, code, name, type, debit: r2(debit), credit: r2(credit),
});

/** Accrual on finalize: expense the earned pay and incentives, credit net pay and statutory dues. */
export function payrollAccrualLines(item: PayrollResult): Line[] {
  const lines: Line[] = [];
  if (item.salaryExpense > 0) lines.push(line("salary_expense", "5600", "Salary expense", "expense", item.salaryExpense, 0));
  if (item.incentives > 0) lines.push(line("incentives_expense", "5610", "Incentives expense", "expense", item.incentives, 0));
  if (item.net > 0) lines.push(line("salary_payable", "2300", "Salary payable", "liability", 0, item.net));
  if (item.statutory > 0) lines.push(line("statutory_payable", "2310", "PF-ESIC-TDS payable", "liability", 0, item.statutory));
  return lines;
}

export function payrollPayLines(net: number, mode: "cash" | "bank", cashOrBankKey: string): Line[] {
  if (!(net > 0)) return [];
  const creditName = mode === "cash" ? "Cash in hand" : "Bank";
  const creditCode = mode === "cash" ? "1000" : "1100";
  return [
    line("salary_payable", "2300", "Salary payable", "liability", net, 0),
    line(cashOrBankKey, creditCode, creditName, "asset", 0, net),
  ];
}

export function payrollJournalProblem(item: PayrollResult): string | null {
  return entryProblem(payrollAccrualLines(item));
}

export function payrollRegisterCsv(rows: {
  name: string; month: string; gross: number; pfEmployee: number; pfEmployer: number;
  esicEmployee: number; esicEmployer: number; pt: number; tds: number; net: number; lwpDays: number;
}[]): string {
  const head = "Name,Month,Gross,LWP days,PF employee,PF employer,ESIC employee,ESIC employer,PT,TDS,Net";
  const body = rows.map((r) => [
    csv(r.name), r.month, r.gross.toFixed(2), r.lwpDays.toFixed(2),
    r.pfEmployee.toFixed(2), r.pfEmployer.toFixed(2), r.esicEmployee.toFixed(2), r.esicEmployer.toFixed(2),
    r.pt.toFixed(2), r.tds.toFixed(2), r.net.toFixed(2),
  ].join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}

const csv = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
