import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { inr, when } from "@/lib/format";
import { SOURCES, filterQuery, readFilters, sourceName } from "@/lib/report-files";
import { closedTickets, paymentRows, staffList, summarise, ticketRows, watchList, type Summary } from "@/lib/reports";
import { viewStoreId } from "@/lib/scope";
import { audit } from "@/lib/server";

function SummaryTable({ label, rows, owner, name, q }: { label: string; rows: Summary[]; owner: boolean; name: string; q: string }) {
  const sum = (f: (s: Summary) => number) => rows.reduce((t, s) => t + f(s), 0);
  const num = "px-2 py-1 text-right tabular-nums whitespace-nowrap";
  return (
    <>
      <ul className="space-y-2 text-sm sm:hidden">
        {[...rows, ...(rows.length > 1 ? [null] : [])].map((s) => {
          const v = (f: (x: Summary) => number) => (s ? f(s) : sum(f));
          const cells: [string, string][] = [
            ["Cash", inr(v((x) => x.cash))], ["UPI", inr(v((x) => x.upi))], ["Bank", inr(v((x) => x.bank))],
            ["Exchange", inr(v((x) => x.exchange))], ["Not yet paid", inr(v((x) => x.unpaid))],
            ...(owner ? [["Margin at quote", inr(v((x) => x.margin))] as [string, string],
              ["Realised", s && s.settled === 0 ? "-" : s ? `${inr(s.realised)} (${s.settled} of ${s.tickets})` : inr(sum((x) => x.realised))] as [string, string]] : []),
          ];
          return (
            <li key={s?.key ?? "total"} className={`rounded-lg border p-3 ${s ? "border-stone-200" : "border-amber-300 bg-amber-50"}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{s?.key ?? "Total"}</span>
                <span className="font-semibold tabular-nums">{inr(v((x) => x.payout))}</span>
              </div>
              <p className="text-stone-600">{v((x) => x.tickets)} tickets · {v((x) => x.fine).toFixed(3)} g pure gold</p>
              <dl className="mt-2 space-y-1">
                {cells.map(([k, val]) => (
                  <div key={k} className="flex justify-between gap-2"><dt className="text-stone-500">{k}</dt><dd className="whitespace-nowrap tabular-nums">{val}</dd></div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-xs text-stone-500">
              <th className="px-2 py-1">{label}</th><th className={num}>Tickets</th><th className={num}>Pure gold g</th><th className={num}>Payout</th>
              <th className={num}>Cash</th><th className={num}>UPI</th><th className={num}>Bank</th><th className={num}>Exchange</th><th className={num}>Not yet paid</th>
              {owner && <th className={num}>Margin at quote</th>}{owner && <th className={num}>Realised</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.key} className="border-b border-stone-100">
                <td className="px-2 py-1 whitespace-nowrap">{s.key}</td><td className={num}>{s.tickets}</td><td className={num}>{s.fine.toFixed(3)}</td><td className={num}>{inr(s.payout)}</td>
                <td className={num}>{inr(s.cash)}</td><td className={num}>{inr(s.upi)}</td><td className={num}>{inr(s.bank)}</td><td className={num}>{inr(s.exchange)}</td><td className={num}>{inr(s.unpaid)}</td>
                {owner && <td className={num}>{inr(s.margin)}</td>}
                {owner && <td className={num}>{s.settled === 0 ? "-" : `${inr(s.realised)} (${s.settled} of ${s.tickets})`}</td>}
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="px-2 py-1">Total</td><td className={num}>{sum((s) => s.tickets)}</td><td className={num}>{sum((s) => s.fine).toFixed(3)}</td><td className={num}>{inr(sum((s) => s.payout))}</td>
              <td className={num}>{inr(sum((s) => s.cash))}</td><td className={num}>{inr(sum((s) => s.upi))}</td><td className={num}>{inr(sum((s) => s.bank))}</td>
              <td className={num}>{inr(sum((s) => s.exchange))}</td><td className={num}>{inr(sum((s) => s.unpaid))}</td>
              {owner && <td className={num}>{inr(sum((s) => s.margin))}</td>}{owner && <td className={num}>{inr(sum((s) => s.realised))}</td>}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-2"><a className="text-sm text-amber-800 underline" href={`/app/reports/export?report=${name}&${q}`}>Download CSV</a></p>
    </>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; source?: string; staff?: string }> }) {
  const user = await requireUser(["owner", "manager", "accountant"]);
  const f = { ...readFilters(await searchParams), storeId: await viewStoreId(user) };
  const owner = user.role === "owner";
  const [rows, closed, payments, watch, staff] = await Promise.all([ticketRows(f), closedTickets(f), paymentRows(f), watchList(f), staffList()]);
  await audit(user.id, "Reports viewed", `${f.from} to ${f.to}${f.source ? `, source ${f.source}` : ""}${f.staff ? `, staff id ${f.staff}` : ""}`);
  const q = filterQuery(f);
  const cash = payments.filter((p) => p.mode === "cash");
  const exceptions = payments.filter((p) => !p.name_matched || p.exception_reason);
  const csv = (name: string) => <a className="text-sm text-amber-800 underline" href={`/app/reports/export?report=${name}&${q}`}>Download CSV</a>;
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Reports</h1>
      <p className="mb-3 text-sm"><Link className="text-amber-800 underline" href="/app/reports/reconcile">Check payouts against a bank statement</Link></p>
      <p className="mb-4 text-sm text-stone-600">Signed purchases by the date the customer signed. Voided and declined tickets are left out of the totals and listed at the bottom.</p>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label className="label" htmlFor="from">From</label><input className="input" id="from" name="from" type="date" defaultValue={f.from} /></div>
        <div><label className="label" htmlFor="to">To</label><input className="input" id="to" name="to" type="date" defaultValue={f.to} /></div>
        <div>
          <label className="label" htmlFor="source">Source</label>
          <select className="input" id="source" name="source" defaultValue={f.source}>
            <option value="">All</option>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="staff">Staff</label>
          <select className="input" id="staff" name="staff" defaultValue={f.staff ?? ""}>
            <option value="">All</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <button className="btn-ghost">Show</button>
      </form>

      {rows.length === 0 ? <p className="card mb-4 text-sm text-stone-500">No signed purchases in these dates.</p> : (
        <>
          <section className="card mb-4" id="daily"><h2 className="mb-2 font-semibold">By day</h2><SummaryTable label="Date" rows={summarise(rows, (r) => r.day)} owner={owner} name="daily" q={q} /></section>
          <section className="card mb-4" id="monthly"><h2 className="mb-2 font-semibold">By month</h2><SummaryTable label="Month" rows={summarise(rows, (r) => r.day.slice(0, 7))} owner={owner} name="monthly" q={q} /></section>
          <section className="card mb-4" id="source"><h2 className="mb-2 font-semibold">By source</h2><SummaryTable label="Source" rows={summarise(rows, (r) => sourceName(r.source))} owner={owner} name="source" q={q} /></section>
          <section className="card mb-4" id="tickets">
            <h2 className="mb-2 font-semibold">Purchases</h2>
            <ul className="divide-y divide-stone-200 text-sm">
              {rows.map((r) => (
                <li key={r.id} className="py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span><Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${r.id}`}>{r.number}</Link> · {r.customer} · {sourceName(r.source)} · {r.staff}</span>
                    <span className="tabular-nums">{r.fine.toFixed(3)} g · {inr(r.total)}</span>
                  </div>
                  <p className="text-stone-600">
                    {when(r.signed_at)} · {r.total - r.cash - r.upi - r.bank - r.exchange > 0 ? `${inr(r.total - r.cash - r.upi - r.bank - r.exchange)} not yet paid` : "paid"}
                    {r.lot_number ? ` · ${r.lot_number} (${r.lot_status})` : " · not in a lot"}
                    {owner && ` · margin at quote ${inr(r.market - r.total)}`}
                    {owner && r.realised !== null && ` · realised ${inr(r.realised)}`}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-2">{csv("tickets")}</p>
          </section>
        </>
      )}

      <section className="card mb-4" id="cash">
        <h2 className="mb-2 font-semibold">Cash paid</h2>
        {cash.length === 0 ? <p className="text-sm text-stone-500">No cash was paid in these dates.</p> : (
          <ul className="divide-y divide-stone-200 text-sm">
            {cash.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-2 py-1">
                <span>{p.day} · {p.customer} · <Link className="underline" href={`/app/tickets/${p.ticket_id}`}>{p.number}</Link></span>
                <span className="tabular-nums">{inr(p.amount)}</span>
              </li>
            ))}
            <li className="flex justify-between py-1 font-semibold"><span>Total cash</span><span className="tabular-nums">{inr(cash.reduce((s, p) => s + p.amount, 0))}</span></li>
          </ul>
        )}
        <p className="mt-2 flex flex-wrap gap-4">{csv("cash")}<a className="text-sm text-amber-800 underline" href={`/app/reports/export?report=payments&${q}`}>Download all payments with bank references</a></p>
      </section>

      <section className="card mb-4" id="watch">
        <h2 className="mb-2 font-semibold">Judgement calls</h2>
        {watch.length === 0 && exceptions.length === 0 ? <p className="text-sm text-stone-500">No red flags, approved melt losses, disputes or payout exceptions in these dates.</p> : (
          <ul className="divide-y divide-stone-200 text-sm">
            {watch.map((w, i) => (
              <li key={`w${i}`} className="py-1"><Link className="font-semibold underline" href={`/app/tickets/${w.id}`}>{w.number}</Link> · {w.customer_name} · <span className="font-medium">{w.kind}</span>{w.detail ? `: ${w.detail}` : ""}</li>
            ))}
            {exceptions.map((p) => (
              <li key={`p${p.id}`} className="py-1">
                <Link className="font-semibold underline" href={`/app/tickets/${p.ticket_id}`}>{p.number}</Link> · {p.customer} · <span className="font-medium">Paid to another name</span>: {inr(p.amount)} to {p.holder_name}. {p.exception_reason}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2">{csv("watch")}</p>
      </section>

      <section className="card" id="closed">
        <h2 className="mb-2 font-semibold">Voided and declined (not in the totals)</h2>
        {closed.length === 0 ? <p className="text-sm text-stone-500">None in these dates.</p> : (
          <ul className="divide-y divide-stone-200 text-sm">
            {closed.map((c) => (
              <li key={c.id} className="py-1">
                <Link className="font-semibold underline" href={`/app/tickets/${c.id}`}>{c.number}</Link> · {c.status} · {c.customer_name} · {when(c.created_at)} · {c.staff}{c.why ? ` · ${c.why}` : ""}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2">{csv("closed")}</p>
      </section>
    </>
  );
}
