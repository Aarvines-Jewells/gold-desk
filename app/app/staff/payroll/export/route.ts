import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { payrollRegisterCsv } from "@/lib/payroll";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export async function GET(req: Request) {
  const user = await requireUser(["owner", "accountant", "area_manager", "hr"]);
  const month = (new URL(req.url).searchParams.get("month") ?? todayIST()).slice(0, 8) + "01";
  const storeId = await viewStoreId(user);
  const rows = await query<{
    name: string; month: string; gross: number; pf_employee: number; pf_employer: number;
    esic_employee: number; esic_employer: number; pt: number; tds: number; net: number; lwp_days: number;
  }>(
    `select u.name, r.month::text as month, i.gross::float8 as gross, i.pf_employee::float8 as pf_employee,
            i.pf_employer::float8 as pf_employer, i.esic_employee::float8 as esic_employee, i.esic_employer::float8 as esic_employer,
            i.pt::float8 as pt, i.tds::float8 as tds, i.net::float8 as net, i.lwp_days::float8 as lwp_days
       from payroll_items i join payroll_runs r on r.id = i.run_id join users u on u.id = i.user_id
      where r.month = $1::date and coalesce(r.store_id,0) = coalesce($2::int,0)
      order by u.name`,
    [month, storeId],
  );
  const csv = payrollRegisterCsv(rows.map((r) => ({
    name: r.name, month: r.month, gross: Number(r.gross), pfEmployee: Number(r.pf_employee), pfEmployer: Number(r.pf_employer),
    esicEmployee: Number(r.esic_employee), esicEmployer: Number(r.esic_employer), pt: Number(r.pt), tds: Number(r.tds),
    net: Number(r.net), lwpDays: Number(r.lwp_days),
  })));
  return new Response(csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="payroll-${month}.csv"` },
  });
}
