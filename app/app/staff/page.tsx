import { saveTarget } from "@/app/hq";
import { checkIn, checkOut, setDuty } from "@/app/os";
import { incentivePayout, meltAccuracy } from "@/lib/ops-rules";
import { PageHeader } from "@/components/PageHeader";
import { StaffTabs } from "@/components/StaffTabs";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { MULTI_STORE, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr, when } from "@/lib/format";
import { todayIST } from "@/lib/rules";
import { listStores, viewStoreId } from "@/lib/scope";

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  const user = await requireUser();
  const { saved, error } = await searchParams;
  const storeId = await viewStoreId(user);
  const day = todayIST();
  const people = await query<{ id: number; name: string; role: string; duty: string; store_id: number | null; store: string | null; active: boolean }>(
    `select u.id, u.name, u.role, u.duty, u.store_id, s.name as store, u.active
       from users u left join stores s on s.id = u.store_id
      where ($1::int is null or u.store_id = $1)
      order by u.name`,
    [user.role === "owner" || MULTI_STORE.includes(user.role) ? storeId : user.id ? (storeId ?? -1) : -1],
  );
  const mine = await query<{ check_in: Date; check_out: Date | null }>(
    "select check_in, check_out from attendance where user_id = $1 and day = $2::date",
    [user.id, day],
  );
  const stats = await query<{ id: number; name: string; tickets: number; payout: number }>(
    `select u.id, u.name, count(t.id)::int as tickets, coalesce(sum(t.total),0)::float8 as payout
       from users u left join tickets t on t.created_by = u.id and t.status = 'signed'
        and (t.signed_at at time zone 'Asia/Kolkata')::date >= date_trunc('month', $2::date)
      where ($1::int is null or u.store_id = $1)
      group by u.id, u.name
      order by payout desc`,
    [storeId, day],
  );
  const stores = user.role === "owner" ? await listStores() : [];
  const tasks = await query<{ id: number; title: string; assignee: string | null; store: string }>(
    `select k.id, k.title, u.name as assignee, s.name as store
       from day_tasks k join stores s on s.id = k.store_id left join users u on u.id = k.assigned_to
      where k.day = $1::date and k.done_at is null and ($2::int is null or k.store_id = $2)`,
    [day, storeId],
  );
  return (
    <>
      <PageHeader title="Staff" description="Check in, see who is buying this month, and open leave, payroll or the document vault." />
      <StaffTabs current="/app/staff" />
      <p className="mb-3 text-sm text-stone-600">{mine[0] ? `Checked in ${when(mine[0].check_in)}${mine[0].check_out ? `, out ${when(mine[0].check_out)}` : ""}` : "Not checked in today."}</p>
      <Notice saved={saved} error={error} />
      <div className="mb-4 flex gap-2">
        <form action={checkIn}><input type="hidden" name="back" value="/app/staff" /><SubmitButton className="btn" pendingText="Saving…">Check in</SubmitButton></form>
        <form action={checkOut}><SubmitButton className="btn-ghost" pendingText="Saving…">Check out</SubmitButton></form>
      </div>
      <h2 className="mb-2 font-semibold">Buying this month</h2>
      <ul className="mb-4 space-y-2 text-sm">
        {stats.map((s) => (
          <li key={s.id} className="card flex justify-between"><span>{s.name}</span><span className="tabular-nums">{s.tickets} tickets · {inr(Number(s.payout))}</span></li>
        ))}
      </ul>
      <h2 className="mb-2 font-semibold">Appraiser scorecards this month</h2>
      <Scorecards storeId={storeId} day={day} owner={user.role === "owner" || user.role === "area_manager"} />
      <h2 className="mb-2 font-semibold">Open tasks today</h2>
      <ul className="mb-4 space-y-2 text-sm">
        {tasks.length === 0 && <li className="text-stone-500">None. Open the day to create the list.</li>}
        {tasks.map((t) => <li key={t.id} className="card">{t.title} · {t.store} · {t.assignee ?? "unassigned"}</li>)}
      </ul>
      {user.role === "owner" && (
        <>
          <h2 className="mb-2 font-semibold">Who works where</h2>
          <ul className="space-y-2 text-sm">
            {people.map((p) => (
              <li key={p.id} className="card">
                <p className="font-semibold">{p.name} · {p.role}{p.duty === "runner" ? " · runner" : ""} · {p.store ?? "no store"}</p>
                <form action={setDuty} className="mt-2 flex flex-wrap gap-2">
                  <input type="hidden" name="user_id" value={p.id} />
                  <select className="input" name="store_id" defaultValue={p.store_id ?? ""}>
                    <option value="">Keep store</option>
                    {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <select className="input" name="duty" defaultValue={p.duty}>
                    <option value="">No pickup duty</option>
                    <option value="runner">Morning pickup runner</option>
                  </select>
                  <SubmitButton className="btn-ghost" pendingText="Saving…">Save</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

async function Scorecards({ storeId, day, owner }: { storeId: number | null; day: string; owner: boolean }) {
  const rows = await query<{ id: number; name: string; grams: number; estimate: number; melt: number; target: number; per: number }>(
    `select u.id, u.name,
            coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100),0)::float8 as grams,
            coalesce(sum(t.estimate_total),0)::float8 as estimate,
            coalesce(sum(t.total),0)::float8 as melt,
            coalesce(max(st.gram_target),0)::float8 as target,
            coalesce(max(st.incentive_per_gram),0)::float8 as per
       from users u
       left join tickets t on t.created_by = u.id and t.status = 'signed'
         and (t.signed_at at time zone 'Asia/Kolkata')::date >= date_trunc('month', $2::date)
       left join ticket_items it on it.ticket_id = t.id and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
       left join staff_targets st on st.user_id = u.id and st.month = date_trunc('month', $2::date)::date
      where ($1::int is null or u.store_id = $1)
      group by u.id, u.name order by grams desc`,
    [storeId, day],
  );
  return (
    <ul className="mb-4 space-y-2 text-sm">
      {rows.map((r) => {
        const acc = meltAccuracy(Number(r.estimate) || Number(r.melt), Number(r.melt));
        const inc = incentivePayout(Number(r.grams), Number(r.target), Number(r.per));
        return (
          <li key={r.id} className="card">
            <p className="font-semibold">{r.name}</p>
            <p>{Number(r.grams).toFixed(3)} g · melt accuracy {acc}% · target {Number(r.target).toFixed(1)} g · incentive {inr(inc.amount)}</p>
            {owner && (
              <form action={saveTarget} className="mt-2 grid gap-2 sm:grid-cols-3">
                <input type="hidden" name="user_id" value={r.id} />
                <input type="hidden" name="store_id" value={storeId ?? ""} />
                <input className="input" name="gram_target" type="number" step="0.001" placeholder="Gram target" defaultValue={r.target || ""} />
                <input className="input" name="incentive_per_gram" type="number" step="0.01" placeholder="Rs per extra gram" defaultValue={r.per || ""} />
                <SubmitButton className="btn-ghost" pendingText="Saving…">Save target</SubmitButton>
              </form>
            )}
          </li>
        );
      })}
    </ul>
  );
}
