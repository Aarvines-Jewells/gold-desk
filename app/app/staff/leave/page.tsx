import { decideLeave, requestLeave } from "@/app/hr";
import { Notice } from "@/components/Notice";
import { StaffTabs } from "@/components/StaffTabs";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { LEAVE_KINDS, LEAVE_LABEL, leaveDaysInMonth, type LeaveKind } from "@/lib/leave-rules";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export default async function LeavePage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const senior = SENIOR.includes(user.role) || user.role === "hr";
  const month = todayIST().slice(0, 8) + "01";
  const rows = await query<{
    id: number; name: string; kind: LeaveKind; from_on: string; to_on: string; reason: string; status: string; user_id: number;
  }>(
    `select r.id, u.name, r.kind, r.from_on::text, r.to_on::text, r.reason, r.status, r.user_id
       from leave_requests r join users u on u.id = r.user_id
      where ($1::int is null or r.store_id = $1) and ($2::boolean or r.user_id = $3)
      order by r.id desc limit 80`,
    [storeId, senior, user.id],
  );
  const mine = rows.filter((r) => r.user_id === user.id).map((r) => ({ kind: r.kind, from_on: r.from_on, to_on: r.to_on, status: r.status }));
  const counts = leaveDaysInMonth(mine, month);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Leave</h1>
      <StaffTabs current="/app/staff/leave" />
      <p className="mb-3 text-sm text-stone-600">CL, SL and EL are paid. Approved LWP days reduce monthly pay. This month you have {counts.paid} paid leave days and {counts.lwp} LWP days.</p>
      <Notice error={error} saved={saved} />
      <form action={requestLeave} className="card mb-4 grid gap-2 sm:grid-cols-2">
        <label className="text-xs">Type
          <select className="input" name="kind">{LEAVE_KINDS.map((k) => <option key={k} value={k}>{k} · {LEAVE_LABEL[k]}</option>)}</select>
        </label>
        <label className="text-xs">Reason<input className="input" name="reason" required minLength={3} /></label>
        <label className="text-xs">From<input className="input" type="date" name="from_on" required defaultValue={todayIST()} /></label>
        <label className="text-xs">To<input className="input" type="date" name="to_on" required defaultValue={todayIST()} /></label>
        <div className="sm:col-span-2"><SubmitButton className="btn" pendingText="Saving…">Submit leave request</SubmitButton></div>
      </form>
      <ul className="space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="card">
            <p className="font-semibold">{r.name} · {r.kind} · {r.from_on} to {r.to_on} · {r.status}</p>
            <p className="text-stone-600">{r.reason}</p>
            {senior && r.status === "pending" && (
              <div className="mt-2 flex flex-wrap gap-2">
                <form action={decideLeave}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="approved" /><SubmitButton className="btn" pendingText="Saving…">Approve</SubmitButton></form>
                <form action={decideLeave}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="status" value="rejected" /><SubmitButton className="btn-ghost" pendingText="Saving…">Reject</SubmitButton></form>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
