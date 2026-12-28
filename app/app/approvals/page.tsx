import { decideApproval, saveApprovalLimit } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { APPROVERS, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { ROLES } from "@/lib/rbac";
import { viewStoreId } from "@/lib/scope";

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(APPROVERS);
  const { error, saved } = await searchParams;
  const view = await viewStoreId(user);
  const rows = await query<{ id: number; kind: string; amount: number; status: string; note: string; maker: string; created_at: Date }>(
    `select a.id, a.kind, a.amount, a.status, a.note, u.name as maker, a.created_at
       from approvals a join users u on u.id = a.maker_id
      where ($1::int is null or a.store_id = $1) order by a.status = 'pending' desc, a.id desc limit 60`,
    [view],
  );
  const limits = await query<{ role: string; kind: string; max_amount: number }>("select role, kind, max_amount from approval_limits where store_id is null order by kind, role");
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Approvals</h1>
      <p className="mb-4 text-sm text-stone-600">Maker-checker queue. Counter up to Rs 50,000, manager Rs 2 lakh, area manager Rs 5 lakh, owner above that. A maker cannot approve their own request.</p>
      <Notice error={error} saved={saved} />
      <ul className="mb-4 space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="card">
            <p className="font-semibold">{r.kind} · {inr(r.amount)} · {r.status}</p>
            <p>Asked by {r.maker}. {r.note}</p>
            {r.status === "pending" && (
              <form action={decideApproval} className="mt-2 flex flex-wrap gap-2">
                <input type="hidden" name="id" value={r.id} />
                <input className="input" name="note" placeholder="Note" />
                <button className="btn" name="decision" value="approve">Approve</button>
                <button className="btn-ghost" name="decision" value="reject">Reject</button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {user.role === "owner" && (
        <section className="card">
          <h2 className="mb-2 font-semibold">Limits</h2>
          <ul className="mb-3 text-sm">{limits.map((l) => <li key={l.role + l.kind}>{l.role} · {l.kind} · {inr(l.max_amount)}</li>)}</ul>
          <form action={saveApprovalLimit} className="grid gap-2 sm:grid-cols-4">
            <select className="input" name="role">{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
            <select className="input" name="kind"><option>payout</option><option>topup</option><option>transfer</option></select>
            <input className="input" name="max_amount" type="number" placeholder="Max Rs" required />
            <SubmitButton className="btn" pendingText="Saving…">Save limit</SubmitButton>
          </form>
        </section>
      )}
    </>
  );
}
