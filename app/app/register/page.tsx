import { SENIOR, requireUser } from "@/lib/auth";
import { purchaseRegister } from "@/lib/data";
import { viewStoreId } from "@/lib/scope";
import { inr, when } from "@/lib/format";
import { idRef, payState, readRange } from "@/lib/register";
import { audit } from "@/lib/server";
import Link from "next/link";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requireUser(SENIOR);
  const sp = await searchParams;
  const { from, to } = readRange(sp.from, sp.to);
  const rows = await purchaseRegister(from, to, await viewStoreId(user));
  await audit(user.id, "Purchase register viewed", `${from} to ${to}, ${rows.length} rows`);
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Purchase register</h1>
      <p className="mb-4 text-sm text-stone-600">Signed purchases, declined quotes and sellers who left, with the reason. The screen masks ID numbers. The CSV, which has the full numbers, is only for a written request.</p>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label className="label" htmlFor="from">From</label><input className="input" id="from" name="from" type="date" defaultValue={from} /></div>
        <div><label className="label" htmlFor="to">To</label><input className="input" id="to" name="to" type="date" defaultValue={to} /></div>
        <button className="btn-ghost">Show</button>
      </form>
      <form className="mb-4 grid gap-2 sm:grid-cols-2" action="/app/register/export">
        <input type="hidden" name="from" value={from} />
        <input type="hidden" name="to" value={to} />
        <label className="text-xs">Notice or letter reference<input className="input" name="notice" required minLength={2} maxLength={80} /></label>
        <label className="text-xs">Given to<input className="input" name="recipient" required minLength={2} maxLength={120} placeholder="Station or auditor" /></label>
        <button className="btn sm:col-span-2">Download the register</button>
      </form>
      <p className="mb-4 text-sm">
        <a className="underline" href={`/app/register/beat?from=${from}&to=${to}`}>Beat register CSV</a>
        {" · "}
        <a className="underline" href={`/app/register/beat?from=${from}&to=${to}&format=pdf`}>Beat register PDF</a>
      </p>
      <p className="mb-3 text-sm">
        {rows.length} purchase{rows.length === 1 ? "" : "s"} · {sum((r) => r.fine ?? 0).toFixed(3)} g pure gold · {inr(sum((r) => r.total ?? 0))} payable · {inr(sum((r) => r.paid))} paid
      </p>
      {rows.length === 0 ? (
        <p className="card text-sm text-stone-500">No signed purchases in these dates.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="card text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span><Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${r.id}`}>{r.number}</Link> · {when(r.signed_at)}</span>
                <span className="font-semibold tabular-nums">{inr(r.total ?? 0)} · {r.status === "signed" ? payState(r) : r.status}{r.left_reason ? ` · ${r.left_reason}` : ""}</span>
              </div>
              <p className="mt-1"><span className="font-medium">{r.legal_name ?? r.customer_name}</span> · {r.phone} · {idRef(r, false)}</p>
              {r.address && <p className="text-stone-600">{r.address}</p>}
              <p className="mt-1">{r.items}</p>
              <p className="text-stone-600">Gross {(r.gross ?? 0).toFixed(2)} g · net {(r.net ?? 0).toFixed(2)} g · pure gold {(r.fine ?? 0).toFixed(3)} g · {r.payments || "no payment recorded"} · staff {r.staff}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-stone-500">ID numbers are masked on screen and written in full in the CSV. Every view and download of this register is recorded.</p>
    </>
  );
}
