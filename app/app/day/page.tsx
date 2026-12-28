import { checkIn, closeDay, openDay, toggleTask } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { when } from "@/lib/format";
import { todayIST } from "@/lib/rules";
import { getStore, viewStoreId } from "@/lib/scope";

export default async function DayPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const day = todayIST();
  if (!storeId) {
    return (
      <>
        <h1 className="mb-2 text-xl font-bold">The day</h1>
        <p className="text-sm text-stone-600">Choose one store at the top. A day is opened and closed per store.</p>
      </>
    );
  }
  const store = await getStore(storeId);
  const [open] = await query<{
    id: number; status: string; opening_cash: number; opening_note: string; scale_ok: boolean; expected_cash: number | null;
    closing_cash: number | null; variance: number | null; variance_reason: string | null; opened_at: Date; closed_at: Date | null;
  }>("select * from business_days where store_id = $1 and day = $2::date", [storeId, day]);
  const tasks = await query<{ id: number; title: string; done_at: Date | null }>(
    "select id, title, done_at from day_tasks where store_id = $1 and day = $2::date order by id",
    [storeId, day],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">The day · {store?.name}</h1>
      <p className="mb-4 text-sm text-stone-600">{day}. Count the cash, confirm the rates and the scale, then work the list. The owner signs the close.</p>
      <Notice error={error} saved={saved} />
      {!open && (
        <form action={openDay} className="card mb-4 space-y-3">
          <h2 className="font-semibold">Open the day</h2>
          <div>
            <label className="label" htmlFor="opening_cash">Cash counted in the drawer (Rs)</label>
            <input className="input" id="opening_cash" name="opening_cash" inputMode="numeric" required />
          </div>
          <div>
            <label className="label" htmlFor="opening_note">Note, required if this does not match the cash book</label>
            <input className="input" id="opening_note" name="opening_note" maxLength={300} />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="scale_ok" className="mt-1 size-4" />
            <span>The scale was checked and its verification certificate is in date.</span>
          </label>
          <div>
            <label className="label" htmlFor="scale_note">If the check failed, what is wrong</label>
            <input className="input" id="scale_note" name="scale_note" maxLength={200} />
          </div>
          <SubmitButton className="btn" pendingText="Opening…">Open the day</SubmitButton>
        </form>
      )}
      {open && (
        <section className="card mb-4 text-sm">
          <p>Opened {when(open.opened_at)} with Rs {open.opening_cash.toLocaleString("en-IN")} counted. Scale {open.scale_ok ? "checked" : "not passed"}.</p>
          {open.opening_note && <p className="mt-1 text-stone-600">{open.opening_note}</p>}
          {open.status === "closed" && (
            <p className="mt-2">Closed at Rs {open.closing_cash?.toLocaleString("en-IN")} against Rs {open.expected_cash?.toLocaleString("en-IN")} expected. Variance Rs {open.variance?.toLocaleString("en-IN")}. {open.variance_reason}</p>
          )}
        </section>
      )}
      {tasks.length > 0 && (
        <ul className="card mb-4 divide-y divide-stone-100">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className={t.done_at ? "text-stone-500 line-through" : ""}>{t.title}</span>
              <form action={toggleTask}>
                <input type="hidden" name="task_id" value={t.id} />
                <button className="btn-ghost min-h-9 px-2 py-1 text-xs">{t.done_at ? "Undo" : "Done"}</button>
              </form>
            </li>
          ))}
        </ul>
      )}
      {open?.status === "open" && (
        <p className="mb-3 text-sm"><a className="underline" href="/app/handover">Shift handover and vault dual custody</a> must be signed by two people before the owner closes the day.</p>
      )}
      {open?.status === "open" && user.role === "owner" && (
        <form action={closeDay} className="card space-y-3">
          <h2 className="font-semibold">Owner sign-off</h2>
          <p className="text-sm text-stone-600">Count the drawer again. The expected figure is the opening count, less cash paid out and cash expenses, plus any melting charge taken in cash.</p>
          <div>
            <label className="label" htmlFor="closing_cash">Cash counted now (Rs)</label>
            <input className="input" id="closing_cash" name="closing_cash" inputMode="numeric" required />
          </div>
          <div>
            <label className="label" htmlFor="variance_reason">Reason if it does not match</label>
            <input className="input" id="variance_reason" name="variance_reason" maxLength={300} />
          </div>
          <SubmitButton className="btn" pendingText="Closing…">Sign and close the day</SubmitButton>
        </form>
      )}
      <form action={checkIn} className="mt-4">
        <input type="hidden" name="back" value="/app/day" />
        <SubmitButton className="btn-ghost" pendingText="Saving…">I am here (check in)</SubmitButton>
      </form>
    </>
  );
}
