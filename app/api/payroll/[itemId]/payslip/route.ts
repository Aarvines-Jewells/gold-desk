import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { getBrand } from "@/lib/data";
import { buildPayslip } from "@/lib/payslip-pdf";
import { audit } from "@/lib/server";

export async function GET(_req: Request, { params }: { params: Promise<{ itemId: string }> }) {
  const user = await requireUser(["owner", "accountant", "area_manager", "manager", "hr"]);
  const id = Number((await params).itemId);
  const [row] = Number.isInteger(id) ? await query<{
    name: string; role: string; month: string; store: string | null;
    days_in_month: number; lwp_days: number; paid_leave_days: number; present_days: number;
    basic: number; hra: number; allowances: number; incentives: number; lwp_deduction: number;
    pf_employee: number; esic_employee: number; pt: number; tds: number; gross: number; net: number;
  }>(
    `select u.name, u.role, r.month::text as month, s.name as store,
            i.days_in_month, i.lwp_days::float8 as lwp_days, i.paid_leave_days::float8 as paid_leave_days, i.present_days::float8 as present_days,
            i.basic::float8 as basic, i.hra::float8 as hra, i.allowances::float8 as allowances, i.incentives::float8 as incentives,
            i.lwp_deduction::float8 as lwp_deduction, i.pf_employee::float8 as pf_employee, i.esic_employee::float8 as esic_employee,
            i.pt::float8 as pt, i.tds::float8 as tds, i.gross::float8 as gross, i.net::float8 as net
       from payroll_items i
       join payroll_runs r on r.id = i.run_id
       join users u on u.id = i.user_id
       left join stores s on s.id = i.store_id
      where i.id = $1`,
    [id],
  ) : [];
  if (!row) return new Response("Not found", { status: 404 });
  const brand = await getBrand();
  await audit(user.id, "Payslip opened", `${row.name} ${row.month}`);
  const bytes = await buildPayslip({
    brand: brand.brandName, staff: row.name, role: row.role, month: row.month, store: row.store ?? "",
    daysInMonth: Number(row.days_in_month), lwpDays: Number(row.lwp_days), paidLeaveDays: Number(row.paid_leave_days),
    presentDays: Number(row.present_days), basic: Number(row.basic), hra: Number(row.hra), allowances: Number(row.allowances),
    incentives: Number(row.incentives), lwpDeduction: Number(row.lwp_deduction), pfEmployee: Number(row.pf_employee),
    esicEmployee: Number(row.esic_employee), pt: Number(row.pt), tds: Number(row.tds), gross: Number(row.gross), net: Number(row.net),
  });
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="payslip-${id}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
