import { saveExpense, voidExpense } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

const CATEGORIES = ["rent", "salaries", "security", "transport", "melting", "marketing", "utilities", "other"];

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(["owner", "manager", "accountant"]);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const rows = await query<{ id: number; category: string; amount: number; mode: string; spent_on: string; note: string; voided_at: Date | null; void_reason: string | null }>(
    `select id, category, amount::float8 as amount, mode, spent_on::text, note, voided_at, void_reason
       from expenses where (($1::int is null and coalesce((select is_test from stores where id = expenses.store_id), false) = false) or store_id = $1) order by id desc limit 100`,
    [storeId],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Expenses</h1>
      <p className="mb-4 text-sm text-stone-600">A void keeps the row and posts the reverse entry. Nothing is deleted.</p>
      <Notice error={error} saved={saved} />
      {!storeId ? <p className="mb-3 text-sm">Choose one store to add an expense. The list shows every store.</p> : (
        <form action={saveExpense} className="card mb-4 grid grid-cols-2 gap-2">
          <label className="text-xs">Category
            <select className="input" name="category">{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </label>
          <label className="text-xs">Amount<input className="input" name="amount" inputMode="decimal" required /></label>
          <label className="text-xs">Paid from
            <select className="input" name="mode"><option value="cash">Cash</option><option value="bank">Bank</option></select>
          </label>
          <label className="text-xs">Date<input className="input" type="date" name="spent_on" defaultValue={todayIST()} /></label>
          <label className="col-span-2 text-xs">Note<input className="input" name="note" /></label>
          <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Record expense</SubmitButton></div>
        </form>
      )}
      <ul className="space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="card">
            <p className={r.voided_at ? "text-stone-400 line-through" : ""}>{r.spent_on} · {r.category} · {inr(Number(r.amount))} · {r.mode}</p>
            {r.note && <p className="text-stone-600">{r.note}</p>}
            {r.void_reason && <p className="text-stone-500">Voided: {r.void_reason}</p>}
            {user.role === "owner" && !r.voided_at && (
              <form action={voidExpense} className="mt-2 flex gap-2">
                <input type="hidden" name="id" value={r.id} />
                <input className="input" name="reason" placeholder="Reason" required minLength={5} />
                <SubmitButton className="btn-ghost" pendingText="Voiding…">Void</SubmitButton>
              </form>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
