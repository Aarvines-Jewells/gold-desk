import Link from "next/link";
import { finalizePayroll, payPayroll, runPayroll, saveSalary } from "@/app/hr";
import { Notice } from "@/components/Notice";
import { StaffTabs } from "@/components/StaffTabs";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(["owner", "accountant", "area_manager", "manager"]);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const month = todayIST().slice(0, 8) + "01";
  const people = await query<{
    id: number; name: string; basic: number | null; hra: number | null; allowances: number | null;
    pf_employee: number | null; pf_employer: number | null; esic_employee: number | null; esic_employer: number | null; pt: number | null; tds: number | null;
  }>(
    `select u.id, u.name, s.basic::float8 as basic, s.hra::float8 as hra, s.allowances::float8 as allowances,
            s.pf_employee::float8 as pf_employee, s.pf_employer::float8 as pf_employer,
            s.esic_employee::float8 as esic_employee, s.esic_employer::float8 as esic_employer, s.pt::float8 as pt, s.tds::float8 as tds
       from users u left join salary_structures s on s.user_id = u.id
      where u.active and ($1::int is null or u.store_id = $1) order by u.name`,
    [storeId],
  );
  const [run] = await query<{ id: number; status: string; month: string }>(
    "select id, status, month::text from payroll_runs where month = $1::date and coalesce(store_id,0) = coalesce($2::int,0)",
    [month, storeId],
  );
  const items = run ? await query<{ id: number; name: string; gross: number; net: number; lwp_days: number; incentives: number }>(
    `select i.id, u.name, i.gross::float8 as gross, i.net::float8 as net, i.lwp_days::float8 as lwp_days, i.incentives::float8 as incentives
       from payroll_items i join users u on u.id = i.user_id where i.run_id = $1 order by u.name`,
    [run.id],
  ) : [];
  const canEdit = user.role === "owner" || user.role === "accountant" || user.role === "area_manager";
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Payroll</h1>
      <StaffTabs current="/app/staff/payroll" />
      <p className="mb-3 text-sm text-stone-600">Monthly run pulls gram incentives and approved LWP. Finalize posts salary journals. Pay clears salary payable to cash or bank.</p>
      <Notice error={error} saved={saved} />
      {canEdit && people.map((p) => (
        <form key={p.id} action={saveSalary} className="card mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <p className="col-span-2 font-semibold sm:col-span-5">{p.name}{p.basic != null ? ` · basic ${inr(p.basic)}` : " · no structure yet"}</p>
          <input type="hidden" name="user_id" value={p.id} />
          {(["basic", "hra", "allowances", "pf_employee", "pf_employer", "esic_employee", "esic_employer", "pt", "tds"] as const).map((k) => (
            <label key={k} className="text-xs capitalize">{k.replace("_", " ")}<input className="input" name={k} inputMode="decimal" defaultValue={p[k] ?? 0} /></label>
          ))}
          <div className="col-span-2 sm:col-span-5"><SubmitButton className="btn-ghost" pendingText="Saving…">Save structure</SubmitButton></div>
        </form>
      ))}
      {canEdit && (
        <form action={runPayroll} className="mb-3 flex flex-wrap gap-2">
          <input type="hidden" name="month" value={month} />
          <SubmitButton className="btn" pendingText="Running…">Run {month.slice(0, 7)} payroll</SubmitButton>
          <Link className="btn-ghost" href={`/app/staff/payroll/export?month=${month}`}>PF / ESIC / TDS CSV</Link>
        </form>
      )}
      {run && (
        <section className="card mb-4 text-sm">
          <p className="font-semibold">Run {run.month} · {run.status}</p>
          <ul className="mt-2 space-y-1">
            {items.map((i) => (
              <li key={i.id} className="flex flex-wrap justify-between gap-2">
                <span>{i.name} · LWP {i.lwp_days} · incentive {inr(i.incentives)}</span>
                <span className="tabular-nums">{inr(i.net)} <Link className="text-amber-800 underline" href={`/api/payroll/${i.id}/payslip`}>Payslip</Link></span>
              </li>
            ))}
          </ul>
          {canEdit && run.status === "draft" && (
            <form action={finalizePayroll} className="mt-3"><input type="hidden" name="run_id" value={run.id} /><SubmitButton className="btn" pendingText="Posting…">Finalize and post journals</SubmitButton></form>
          )}
          {canEdit && run.status === "finalized" && (
            <form action={payPayroll} className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="run_id" value={run.id} />
              <select className="input" name="mode"><option value="bank">Bank</option><option value="cash">Cash</option></select>
              <SubmitButton className="btn" pendingText="Paying…">Pay net salaries</SubmitButton>
            </form>
          )}
        </section>
      )}
    </>
  );
}
