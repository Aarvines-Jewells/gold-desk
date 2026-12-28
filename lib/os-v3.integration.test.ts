import assert from "node:assert/strict";
import { test } from "node:test";
import { billTax, itcCsv, vendorAccrualLines, vendorPayLines } from "./ap-rules.ts";
import { refreshFollowupQueue, logLeadMessage } from "./followup-data.ts";
import { leaveDaysInMonth } from "./leave-rules.ts";
import { MARKETING_SCHEMA } from "./marketing-schema.ts";
import { handleMetaWebhook } from "./meta.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";
import { OS_SCHEMA_V3 } from "./os-schema-v3.ts";
import { computePayroll, payrollAccrualLines, payrollPayLines } from "./payroll.ts";
import type { Query } from "./query.ts";
import { SCHEMA } from "./schema.ts";
import { policeCertsDue } from "./vault-rules.ts";

const url = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL || "";

async function withDb(fn: (q: Query, exec: (sql: string) => Promise<void>) => Promise<void>) {
  if (url) {
    const postgres = (await import("postgres")).default;
    const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
    try {
      await sql.unsafe("drop schema public cascade; create schema public;");
      await fn(
        async (text, params = []) => (await sql.unsafe(text, params as never[])) as never,
        async (text) => { await sql.unsafe(text); },
      );
    } finally {
      await sql.end({ timeout: 2 });
    }
    return;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  await fn(
    async (text, params = []) => (await db.query(text, params)).rows as never,
    async (text) => { await db.exec(text); },
  );
  await db.close();
}

async function post(q: Query, source: string, sourceId: string, lines: { key: string; code: string; name: string; type: string; debit: number; credit: number }[]) {
  const ids: number[] = [];
  for (const l of lines) {
    const [acc] = await q<{ id: number }>(
      `insert into accounts (code, name, type, system_key) values ($1,$2,$3,$4)
       on conflict (system_key) do update set name = excluded.name returning id`,
      [l.code, l.name, l.type, l.key],
    );
    ids.push(acc.id);
  }
  const [j] = await q<{ id: number }>(
    `insert into journals (entry_date, source, source_id, memo) values (current_date, $1, $2, $3) returning id`,
    [source, sourceId, source],
  );
  for (let i = 0; i < lines.length; i++) {
    await q("insert into journal_lines (journal_id, account_id, debit, credit) values ($1,$2,$3,$4)", [
      j.id, ids[i], lines[i].debit.toFixed(2), lines[i].credit.toFixed(2),
    ]);
  }
}

test("v3 schema applies on a signed GD-00003 ticket and runs HR, AP and follow-up workflows", async () => {
  await withDb(async (q, exec) => {
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA);
    await q("insert into users (email, name, role, password_hash) values ('owner@test', 'Owner', 'owner', 'x'), ('staff@test', 'Asha', 'counter', 'x')");
    const [{ id: uid }] = await q<{ id: number }>("select id from users where email = 'owner@test'");
    const [{ id: staffId }] = await q<{ id: number }>("select id from users where email = 'staff@test'");
    const [{ id: sid }] = await q<{ id: number }>("select id from stores where code = 'GGN'");
    await q(
      `insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
       values ('GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', $1, $2, now(), 10000)`,
      [uid, sid],
    );

    await exec(OS_SCHEMA_V3);
    await exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);

    const ticket = await q<{ customer_name: string }>("select customer_name from tickets where number = 'GD-00003'");
    assert.equal(ticket[0].customer_name, "Prod Seller");
    await assert.rejects(() => q("update tickets set customer_name = 'Hacked' where number = 'GD-00003'"), /signed and can no longer be changed/);

    const tables = await q<{ tablename: string }>(
      `select tablename from pg_tables where tablename in (
         'leave_requests','salary_structures','payroll_runs','payroll_items','staff_documents',
         'vendors','vendor_bills','followup_rules','followup_queue','lead_messages','founder_targets'
       )`,
    );
    assert.equal(tables.length, 11);

    await q(
      `insert into leave_requests (user_id, store_id, kind, from_on, to_on, reason, status)
       values ($1,$2,'LWP','2026-12-10','2026-12-11','unpaid', 'approved'),
              ($1,$2,'CL','2026-12-15','2026-12-15','family', 'approved')`,
      [staffId, sid],
    );
    const leaves = await q<{ kind: "CL" | "SL" | "EL" | "LWP"; from_on: string; to_on: string; status: string }>(
      "select kind, from_on::text, to_on::text, status from leave_requests where user_id = $1", [staffId],
    );
    const days = leaveDaysInMonth(leaves, "2026-12-01");
    assert.equal(days.lwp, 2);
    assert.equal(days.paid, 1);

    await q(
      `insert into salary_structures (user_id, store_id, basic, hra, allowances, pf_employee, pf_employer, esic_employee, esic_employer, pt, tds)
       values ($1,$2,20000,8000,2000,1800,1800,150,650,200,500)`,
      [staffId, sid],
    );
    const pay = computePayroll({
      month: "2026-12-01", lwpDays: days.lwp, paidLeaveDays: days.paid, presentDays: 20, incentives: 500,
      basic: 20000, hra: 8000, allowances: 2000, pfEmployee: 1800, pfEmployer: 1800, esicEmployee: 150, esicEmployer: 650, pt: 200, tds: 500,
    });
    await q("insert into payroll_runs (store_id, month, created_by, status) values ($1,'2026-12-01',$2,'draft')", [sid, uid]);
    const [{ id: runId }] = await q<{ id: number }>("select id from payroll_runs");
    await q(
      `insert into payroll_items (run_id, user_id, store_id, days_in_month, lwp_days, paid_leave_days, present_days, basic, hra, allowances, incentives, lwp_deduction, pf_employee, pf_employer, esic_employee, esic_employer, pt, tds, gross, net)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
      [runId, staffId, sid, pay.daysInMonth, pay.lwpDays, pay.paidLeaveDays, pay.presentDays, pay.basic, pay.hra, pay.allowances, pay.incentives, pay.lwpDeduction, pay.pfEmployee, pay.pfEmployer, pay.esicEmployee, pay.esicEmployer, pay.pt, pay.tds, pay.gross, pay.net],
    );
    await post(q, "payroll", "1", payrollAccrualLines(pay));
    await post(q, "payroll_pay", "1", payrollPayLines(pay.net, "bank", "bank:1"));
    const payrollJ = await q<{ n: number }>("select count(*)::int as n from journals where source in ('payroll','payroll_pay')");
    assert.equal(payrollJ[0].n, 2);

    await q(
      `insert into staff_documents (user_id, store_id, kind, title, expires_on) values ($1,$2,'police_verification','PV','2027-01-10')`,
      [staffId, sid],
    );
    const docs = await q<{ kind: string; expires_on: string | null }>("select kind, expires_on::text from staff_documents");
    assert.equal(policeCertsDue(docs, "2026-12-28").length, 1);

    await q(
      `insert into vendors (store_id, name, category, gstin, tds_section, tds_rate, created_by)
       values ($1,'Landlord','landlord','06AAACA1234A1Z5','194I',10,$2)`,
      [sid, uid],
    );
    const tax = billTax({ taxable: 10000, gstRate: 18, buyerGstin: "06AAACA1234A1Z5", vendorGstin: "06AAACA1234A1Z5", tdsRate: 10 });
    await q(
      `insert into vendor_bills (vendor_id, store_id, invoice_no, invoice_on, due_on, taxable, cgst, sgst, igst, tds, net_payable, status, created_by)
       values (1,$1,'INV-9','2026-12-01','2026-12-10',$2,$3,$4,$5,$6,$7,'approved',$8)`,
      [sid, tax.taxable, tax.cgst, tax.sgst, tax.igst, tax.tds, tax.netPayable, uid],
    );
    await post(q, "vendor_bill", "1", vendorAccrualLines({
      expenseKey: "expense:rent", taxable: tax.taxable, cgst: tax.cgst, sgst: tax.sgst, igst: tax.igst, tds: tax.tds, netPayable: tax.netPayable,
    }));
    await post(q, "vendor_pay", "1", vendorPayLines(tax.netPayable, "cash", `cash:${sid}`));
    const csv = itcCsv([{ invoice_no: "INV-9", invoice_on: "2026-12-01", vendor: "Landlord", gstin: "06AAACA1234A1Z5", taxable: tax.taxable, cgst: tax.cgst, sgst: tax.sgst, igst: tax.igst, tds: tax.tds, net_payable: tax.netPayable }]);
    assert.match(csv, /INV-9/);

    await q(
      `insert into call_logs (store_id, provider, external_call_id, from_number, outcome, created_at)
       values ($1,'exotel','c1','9811100099','missed', now() - interval '3 hours')`,
      [sid],
    );
    await refreshFollowupQueue(q, new Date());
    const queued = await q<{ kind: string }>("select kind from followup_queue where kind = 'missed_call'");
    assert.equal(queued.length, 1);

    const wa = await handleMetaWebhook(q, {
      object: "whatsapp_business_account",
      entry: [{ changes: [{ field: "messages", value: { contacts: [{ wa_id: "919811100088", profile: { name: "WA" } }], messages: [{ from: "919811100088", id: "wamid.1", text: { body: "Today rate?" } }] } }] }],
    });
    assert.equal(wa.leads.length, 1);
    await logLeadMessage(q, { leadId: wa.leads[0], storeId: sid, direction: "outbound", channel: "whatsapp", body: "22K is on the board." });
    const thread = await q<{ direction: string }>("select direction from lead_messages where lead_id = $1 order by id", [wa.leads[0]]);
    assert.deepEqual(thread.map((m) => m.direction), ["inbound", "outbound"]);

    const loans = await q("select tablename from pg_tables where tablename like '%pledge%' or tablename like '%gold_loan%'");
    assert.equal(loans.length, 0);
  });
});
