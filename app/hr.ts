"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SENIOR, requireUser } from "@/lib/auth";
import { query, tx } from "@/lib/db";
import { leaveDaysInMonth, leaveProblem, monthBounds, type LeaveKind } from "@/lib/leave-rules";
import { cashKey } from "@/lib/ledger";
import { incentivePayout } from "@/lib/ops-rules";
import { computePayroll, payrollAccrualLines, payrollPayLines } from "@/lib/payroll";
import { postJournal } from "@/lib/postings";
import { todayIST } from "@/lib/rules";
import { viewStoreId, writeStoreId } from "@/lib/scope";
import { audit, fail } from "@/lib/server";
import { FILE_KIND_FOR_DOC, STAFF_DOC_KINDS, type StaffDocKind } from "@/lib/vault-rules";

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
const num = (form: FormData, k: string) => Number(String(form.get(k) ?? "0").replace(/,/g, ""));

function back(path: string, saved = "1") {
  revalidatePath(path);
  redirect(`${path}?saved=${saved}`);
}

export async function requestLeave(form: FormData) {
  const user = await requireUser();
  const path = "/app/staff/leave";
  const kind = text(form, "kind", 8);
  const fromOn = text(form, "from_on", 10);
  const toOn = text(form, "to_on", 10);
  const reason = text(form, "reason", 300);
  const problem = leaveProblem({ kind, fromOn, toOn, reason });
  if (problem) fail(path, problem);
  const storeId = user.store_id ?? (await viewStoreId(user));
  await query(
    `insert into leave_requests (user_id, store_id, kind, from_on, to_on, reason) values ($1,$2,$3,$4::date,$5::date,$6)`,
    [user.id, storeId, kind, fromOn, toOn, reason],
  );
  await audit(user.id, "Leave requested", `${kind} ${fromOn} to ${toOn}`);
  back(path);
}

export async function decideLeave(form: FormData) {
  const user = await requireUser(SENIOR);
  const path = "/app/staff/leave";
  const id = Number(form.get("id"));
  const status = text(form, "status", 12);
  if (!Number.isInteger(id) || (status !== "approved" && status !== "rejected")) fail(path, "Choose approve or reject.");
  const [row] = await query<{ id: number; status: string }>("select id, status from leave_requests where id = $1", [id]);
  if (!row || row.status !== "pending") fail(path, "That leave request is no longer pending.");
  await query(
    `update leave_requests set status = $2, decided_by = $3, decided_at = now(), decided_note = $4 where id = $1`,
    [id, status, user.id, text(form, "note", 200)],
  );
  await audit(user.id, status === "approved" ? "Leave approved" : "Leave rejected", String(id));
  back(path);
}

export async function saveSalary(form: FormData) {
  const user = await requireUser(["owner", "accountant", "area_manager"]);
  const path = "/app/staff/payroll";
  const userId = Number(form.get("user_id"));
  if (!Number.isInteger(userId)) fail(path, "Choose a staff member.");
  const [staff] = await query<{ store_id: number | null }>("select store_id from users where id = $1", [userId]);
  if (!staff) fail(path, "That staff member was not found.");
  await query(
    `insert into salary_structures (user_id, store_id, basic, hra, allowances, pf_employee, pf_employer, esic_employee, esic_employer, pt, tds, updated_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     on conflict (user_id) do update set
       store_id = excluded.store_id, basic = excluded.basic, hra = excluded.hra, allowances = excluded.allowances,
       pf_employee = excluded.pf_employee, pf_employer = excluded.pf_employer, esic_employee = excluded.esic_employee,
       esic_employer = excluded.esic_employer, pt = excluded.pt, tds = excluded.tds, updated_by = excluded.updated_by, updated_at = now()`,
    [userId, staff.store_id, num(form, "basic"), num(form, "hra"), num(form, "allowances"),
      num(form, "pf_employee"), num(form, "pf_employer"), num(form, "esic_employee"), num(form, "esic_employer"),
      num(form, "pt"), num(form, "tds"), user.id],
  );
  await audit(user.id, "Salary structure saved", String(userId));
  back(path);
}

export async function runPayroll(form: FormData) {
  const user = await requireUser(["owner", "accountant", "area_manager"]);
  const path = "/app/staff/payroll";
  const month = (text(form, "month", 10) || todayIST()).slice(0, 8) + "01";
  const storeId = await viewStoreId(user);
  const { start, end } = monthBounds(month);
  const staff = await query<{
    id: number; store_id: number | null; basic: number; hra: number; allowances: number;
    pf_employee: number; pf_employer: number; esic_employee: number; esic_employer: number; pt: number; tds: number;
  }>(
    `select u.id, u.store_id, s.basic::float8 as basic, s.hra::float8 as hra, s.allowances::float8 as allowances,
            s.pf_employee::float8 as pf_employee, s.pf_employer::float8 as pf_employer,
            s.esic_employee::float8 as esic_employee, s.esic_employer::float8 as esic_employer,
            s.pt::float8 as pt, s.tds::float8 as tds
       from users u join salary_structures s on s.user_id = u.id
      where u.active and ($1::int is null or u.store_id = $1)`,
    [storeId],
  );
  if (staff.length === 0) fail(path, "Save a salary structure before running payroll.");

  await tx(async (q) => {
    const [existing] = await q<{ id: number; status: string }>(
      "select id, status from payroll_runs where month = $1::date and coalesce(store_id, 0) = coalesce($2::int, 0)",
      [month, storeId],
    );
    if (existing && existing.status !== "draft") fail(path, "This month's payroll is already finalized.");
    let runId = existing?.id;
    if (!runId) {
      const [run] = await q<{ id: number }>(
        "insert into payroll_runs (store_id, month, created_by) values ($1,$2::date,$3) returning id",
        [storeId, month, user.id],
      );
      runId = run.id;
    } else {
      await q("delete from payroll_items where run_id = $1", [runId]);
    }
    for (const s of staff) {
      const leaves = await q<{ kind: LeaveKind; from_on: string; to_on: string; status: string }>(
        "select kind, from_on::text, to_on::text, status from leave_requests where user_id = $1",
        [s.id],
      );
      const days = leaveDaysInMonth(leaves, month);
      const [att] = await q<{ n: number }>(
        "select count(*)::int as n from attendance where user_id = $1 and day between $2::date and $3::date",
        [s.id, start, end],
      );
      const [score] = await q<{ grams: number; target: number; per: number }>(
        `select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100),0)::float8 as grams,
                coalesce(max(st.gram_target),0)::float8 as target,
                coalesce(max(st.incentive_per_gram),0)::float8 as per
           from tickets t
           left join ticket_items it on it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
           left join staff_targets st on st.user_id = t.created_by and st.month = $2::date
          where t.created_by = $1 and t.status = 'signed'
            and (t.signed_at at time zone 'Asia/Kolkata')::date between $3::date and $4::date`,
        [s.id, month, start, end],
      );
      const incentives = incentivePayout(Number(score?.grams ?? 0), Number(score?.target ?? 0), Number(score?.per ?? 0)).amount;
      const item = computePayroll({
        month, lwpDays: days.lwp, paidLeaveDays: days.paid, presentDays: Number(att?.n ?? 0), incentives,
        basic: Number(s.basic), hra: Number(s.hra), allowances: Number(s.allowances),
        pfEmployee: Number(s.pf_employee), pfEmployer: Number(s.pf_employer),
        esicEmployee: Number(s.esic_employee), esicEmployer: Number(s.esic_employer),
        pt: Number(s.pt), tds: Number(s.tds),
      });
      await q(
        `insert into payroll_items (
           run_id, user_id, store_id, days_in_month, lwp_days, paid_leave_days, present_days,
           basic, hra, allowances, incentives, lwp_deduction, pf_employee, pf_employer, esic_employee, esic_employer, pt, tds, gross, net
         ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [runId, s.id, s.store_id, item.daysInMonth, item.lwpDays, item.paidLeaveDays, item.presentDays,
          item.basic, item.hra, item.allowances, item.incentives, item.lwpDeduction,
          item.pfEmployee, item.pfEmployer, item.esicEmployee, item.esicEmployer, item.pt, item.tds, item.gross, item.net],
      );
    }
  });
  await audit(user.id, "Payroll drafted", month);
  back(path);
}

export async function finalizePayroll(form: FormData) {
  const user = await requireUser(["owner", "accountant"]);
  const path = "/app/staff/payroll";
  const id = Number(form.get("run_id"));
  const [run] = await query<{ id: number; status: string; month: string; store_id: number | null }>(
    "select id, status, month::text, store_id from payroll_runs where id = $1", [id],
  );
  if (!run || run.status !== "draft") fail(path, "That payroll run cannot be finalized.");
  const items = await query<{
    id: number; user_id: number; store_id: number | null; net: number; incentives: number;
    basic: number; hra: number; allowances: number; pf_employee: number; pf_employer: number;
    esic_employee: number; esic_employer: number; pt: number; tds: number; gross: number;
    lwp_days: number; paid_leave_days: number; present_days: number; days_in_month: number; lwp_deduction: number;
  }>(
    `select id, user_id, store_id, net::float8 as net, incentives::float8 as incentives,
            basic::float8 as basic, hra::float8 as hra, allowances::float8 as allowances,
            pf_employee::float8 as pf_employee, pf_employer::float8 as pf_employer,
            esic_employee::float8 as esic_employee, esic_employer::float8 as esic_employer,
            pt::float8 as pt, tds::float8 as tds, gross::float8 as gross,
            lwp_days::float8 as lwp_days, paid_leave_days::float8 as paid_leave_days,
            present_days::float8 as present_days, days_in_month, lwp_deduction::float8 as lwp_deduction
       from payroll_items where run_id = $1`,
    [id],
  );
  for (const row of items) {
    const stored = {
      daysInMonth: Number(row.days_in_month),
      lwpDays: Number(row.lwp_days),
      paidLeaveDays: Number(row.paid_leave_days),
      presentDays: Number(row.present_days),
      basic: Number(row.basic), hra: Number(row.hra), allowances: Number(row.allowances),
      incentives: Number(row.incentives), lwpDeduction: Number(row.lwp_deduction),
      pfEmployee: Number(row.pf_employee), pfEmployer: Number(row.pf_employer),
      esicEmployee: Number(row.esic_employee), esicEmployer: Number(row.esic_employer),
      pt: Number(row.pt), tds: Number(row.tds), gross: Number(row.gross), net: Number(row.net),
      salaryExpense: Number(row.basic) + Number(row.hra) + Number(row.allowances) + Number(row.pf_employer) + Number(row.esic_employer),
      statutory: Number(row.pf_employee) + Number(row.pf_employer) + Number(row.esic_employee) + Number(row.esic_employer) + Number(row.pt) + Number(row.tds),
    };
    await postJournal(query, {
      storeId: row.store_id ?? run.store_id,
      date: run.month,
      source: "payroll",
      sourceId: String(row.id),
      memo: `Payroll ${run.month} staff ${row.user_id}`,
      userId: user.id,
      lines: payrollAccrualLines(stored),
    });
  }
  await query("update payroll_runs set status = 'finalized', finalized_by = $2, finalized_at = now() where id = $1", [id, user.id]);
  await audit(user.id, "Payroll finalized", String(id));
  back(path);
}

export async function payPayroll(form: FormData) {
  const user = await requireUser(["owner", "accountant"]);
  const path = "/app/staff/payroll";
  const id = Number(form.get("run_id"));
  const mode = text(form, "mode", 8) === "cash" ? "cash" : "bank";
  const [run] = await query<{ id: number; status: string; month: string; store_id: number | null }>(
    "select id, status, month::text, store_id from payroll_runs where id = $1", [id],
  );
  if (!run || run.status !== "finalized") fail(path, "Finalize payroll before paying it.");
  const items = await query<{ id: number; store_id: number | null; net: number }>(
    "select id, store_id, net::float8 as net from payroll_items where run_id = $1", [id],
  );
  const [bank] = await query<{ id: number }>("select id from bank_accounts where active order by id limit 1");
  for (const row of items) {
    const storeId = row.store_id ?? run.store_id ?? (await writeStoreId(user));
    const key = mode === "cash" ? cashKey(storeId) : `bank:${bank?.id ?? 1}`;
    await postJournal(query, {
      storeId, date: todayIST(), source: "payroll_pay", sourceId: String(row.id),
      memo: `Salary paid ${run.month} item ${row.id}`, userId: user.id,
      lines: payrollPayLines(Number(row.net), mode, key),
    });
  }
  await query("update payroll_runs set status = 'paid', paid_by = $2, paid_at = now() where id = $1", [id, user.id]);
  await audit(user.id, "Payroll paid", String(id));
  back(path);
}

export async function uploadStaffDocument(form: FormData) {
  const user = await requireUser();
  const path = "/app/staff/documents";
  const senior = SENIOR.includes(user.role) || user.role === "accountant";
  const userId = senior ? Number(form.get("user_id") || user.id) : user.id;
  const kind = text(form, "kind", 40) as StaffDocKind;
  if (!STAFF_DOC_KINDS.includes(kind)) fail(path, "Choose a document type.");
  const file = form.get("file");
  if (!(file instanceof File) || file.size < 10) fail(path, "Attach a photo or PDF.");
  const upload = file as File;
  if (upload.size > 4_000_000) fail(path, "Keep the file under 4 MB.");
  const buf = Buffer.from(await upload.arrayBuffer());
  const mime = upload.type || "application/octet-stream";
  const sha = createHash("sha256").update(buf).digest("hex");
  const [staff] = await query<{ store_id: number | null }>("select store_id from users where id = $1", [userId]);
  if (!staff) fail(path, "That staff member was not found.");
  const [saved] = await query<{ id: number }>(
    `insert into files (ticket_id, kind, mime, data, size, sha256, retain_until, uploaded_by)
     values (null, $1, $2, $3, $4, $5, (current_date + interval '8 years')::date, $6) returning id`,
    [FILE_KIND_FOR_DOC[kind], mime, buf, buf.length, sha, user.id],
  );
  await query(
    `insert into staff_documents (user_id, store_id, kind, title, file_id, issued_on, expires_on, note, uploaded_by)
     values ($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9)`,
    [userId, staff.store_id, kind, text(form, "title", 80) || kind, saved.id,
      text(form, "issued_on", 10) || null, text(form, "expires_on", 10) || null, text(form, "note", 200), user.id],
  );
  await audit(user.id, "Staff document uploaded", `${kind} for ${userId}`);
  back(path);
}
