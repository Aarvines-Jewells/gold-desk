import { addStr } from "@/app/books";
import { addHold, setHoldActive } from "@/app/compliance";
import { STR_DECISIONS } from "@/lib/books";
import { listStr } from "@/lib/books-data";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { listHolds } from "@/lib/data";
import { when } from "@/lib/format";
import { mask } from "@/lib/rules";

export default async function HoldsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(SENIOR);
  const [{ error, saved }, holds, strs] = await Promise.all([searchParams, listHolds(), user.role === "owner" ? listStr() : []]);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Hold list</h1>
      <p className="mb-4 text-sm text-stone-600">
        People you must not buy from. A matching phone number, ID number or bank account stops the ticket or the payment. A matching name only shows a warning, because names repeat.
      </p>
      <Notice error={error} saved={saved} />
      <section className="card mb-4">
        <h2 className="mb-3 font-semibold">Add a person</h2>
        <form action={addHold} className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="name">Name</label><input className="input" id="name" name="name" maxLength={80} /></div>
          <div><label className="label" htmlFor="phone">Mobile</label><input className="input" id="phone" name="phone" type="tel" inputMode="tel" maxLength={20} /></div>
          <div><label className="label" htmlFor="id_number">PAN or other ID number</label><input className="input uppercase" id="id_number" name="id_number" maxLength={30} autoComplete="off" /></div>
          <div><label className="label" htmlFor="account_no">Bank account number</label><input className="input" id="account_no" name="account_no" inputMode="numeric" maxLength={20} autoComplete="off" /></div>
          <div>
            <label className="label" htmlFor="source">Asked for by</label>
            <select className="input" id="source" name="source" defaultValue="internal"><option value="internal">Our own decision</option><option value="police">Police</option></select>
          </div>
          <div><label className="label" htmlFor="note">Reason</label><input className="input" id="note" name="note" required minLength={5} maxLength={300} /></div>
          <div className="sm:col-span-2"><SubmitButton pendingText="Adding…">Add to the hold list</SubmitButton></div>
        </form>
      </section>
      {holds.length === 0 ? <p className="card text-sm text-stone-500">Nobody is on the hold list.</p> : (
        <ul className="space-y-2">
          {holds.map((h) => (
            <li key={h.id} className={`card text-sm ${h.active ? "" : "text-stone-500"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="font-medium">
                  {[h.name, h.phone, h.id_number && `ID ${mask(h.id_number)}`, h.account_no && `account ${mask(h.account_no)}`].filter(Boolean).join(" · ")}
                  {!h.active && " (switched off)"}
                </p>
                <form action={setHoldActive}>
                  <input type="hidden" name="id" value={h.id} />
                  <input type="hidden" name="active" value={h.active ? "0" : "1"} />
                  <button className="text-sm text-amber-800 underline">{h.active ? "Switch off" : "Switch on"}</button>
                </form>
              </div>
              <p>{h.note}</p>
              <p className="text-xs text-stone-500">{h.source === "police" ? "Police request" : "Our own decision"} · added {when(h.added_at)}{h.added_by_name ? ` by ${h.added_by_name}` : ""}</p>
            </li>
          ))}
        </ul>
      )}
      {user.role === "owner" && (
        <section className="card mt-4" id="str">
          <h2 className="mb-1 font-semibold">Suspicious transaction log (owner only)</h2>
          <p className="mb-3 text-sm text-stone-600">A private record of sales that looked wrong and what you decided. Entries cannot be edited or deleted. Staff and the customer never see this.</p>
          <form action={addStr} className="grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="str_ticket">Ticket number (if any)</label><input className="input uppercase" id="str_ticket" name="ticket_number" maxLength={20} placeholder="GD-00012" /></div>
            <div>
              <label className="label" htmlFor="str_decision">Decision</label>
              <select className="input" id="str_decision" name="decision" defaultValue="watch">{Object.entries(STR_DECISIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </div>
            <div className="sm:col-span-2"><label className="label" htmlFor="str_note">What looked suspicious, and what you did</label><textarea className="input" id="str_note" name="note" required minLength={10} maxLength={500} rows={3} /></div>
            <div className="sm:col-span-2"><SubmitButton className="btn-ghost" pendingText="Adding…">Add entry</SubmitButton></div>
          </form>
          {strs.length > 0 && (
            <ol className="mt-3 space-y-2 text-sm">
              {strs.map((s) => (
                <li key={s.id} className="rounded-lg border border-stone-200 p-3">
                  <p className="font-medium">{STR_DECISIONS[s.decision]}{s.ticket_number ? ` · ${s.ticket_number}` : ""}</p>
                  <p>{s.note}</p>
                  <p className="text-xs text-stone-500">{when(s.created_at)} · {s.user_name}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </>
  );
}
