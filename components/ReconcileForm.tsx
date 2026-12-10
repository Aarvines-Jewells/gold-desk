"use client";

import Link from "next/link";
import { useActionState } from "react";
import { checkStatement } from "@/app/reconcile";
import { inr } from "@/lib/format";

const LABEL = { matched: "Found, amount agrees", amount_differs: "Reference found, amount differs", missing: "Not in the statement" } as const;
const TONE = { matched: "text-green-800", amount_differs: "font-semibold text-red-700", missing: "font-semibold text-red-700" } as const;

export function ReconcileForm({ from, to }: { from: string; to: string }) {
  const [state, action, pending] = useActionState(checkStatement, null);
  const rows = state?.rows;
  const bad = rows?.filter((r) => r.status !== "matched").length ?? 0;
  return (
    <>
      <form action={action} className="card mb-4 grid gap-3 sm:grid-cols-4">
        <div><label className="label" htmlFor="from">From</label><input className="input" id="from" name="from" type="date" required defaultValue={state?.from ?? from} /></div>
        <div><label className="label" htmlFor="to">To</label><input className="input" id="to" name="to" type="date" required defaultValue={state?.to ?? to} /></div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor="statement">Bank statement (CSV or text)</label>
          <input className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-stone-300 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium"
            id="statement" name="statement" type="file" accept=".csv,.txt,text/csv,text/plain" required />
        </div>
        <div className="sm:col-span-4"><button className="btn" disabled={pending} aria-busy={pending}>{pending ? "Checking…" : "Check payouts against the statement"}</button></div>
      </form>
      {state?.error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {rows && (
        <section className="card">
          <h2 className="mb-1 font-semibold">{state.from} to {state.to}, checked against {state.file}</h2>
          {rows.length === 0 ? <p className="text-sm text-stone-500">No UPI or bank payouts in these dates.</p> : (
            <>
              <p className={`mb-2 text-sm ${bad > 0 ? "font-semibold text-red-700" : "text-green-800"}`}>
                {bad === 0 ? `All ${rows.length} payouts are in the statement with the right amount.` : `${bad} of ${rows.length} payouts need a look.`}
              </p>
              <ul className="divide-y divide-stone-200 text-sm">
                {rows.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                    <span>
                      <Link className="font-semibold underline" href={`/app/tickets/${r.ticket_id}`}>{r.number}</Link> · {r.day} · {r.customer} · {r.mode.toUpperCase()} {inr(r.amount)}
                      <br /><span className="break-all text-xs text-stone-500">Reference {r.utr || "none recorded"}</span>
                    </span>
                    <span className={TONE[r.status]}>{LABEL[r.status]}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </>
  );
}
