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
      <p className="mb-4 text-sm text-stone-600">Every purchase the customer has signed for, in the form the police or an auditor ask for. It cannot be edited.</p>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <div><label className="label" htmlFor="from">From</label><input className="input" id="from" name="from" type="date" defaultValue={from} /></div>
        <div><label className="label" htmlFor="to">To</label><input className="input" id="to" name="to" type="date" defaultValue={to} /></div>
        <button className="btn-ghost">Show</button>
        <a className="btn" href={`/app/register/export?from=${from}&to=${to}`}>Download CSV</a>
      </form>
      <p className="mb-3 text-sm">
        {rows.length} purchase{rows.length === 1 ? "" : "s"} · {sum((r) => r.fine).toFixed(3)} g pure gold · {inr(sum((r) => r.total))} payable · {inr(sum((r) => r.paid))} paid
      </p>
      {rows.length === 0 ? (
        <p className="card text-sm text-stone-500">No signed purchases in these dates.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id} className="card text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span><Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${r.id}`}>{r.number}</Link> · {when(r.signed_at)}</span>
                <span className="font-semibold tabular-nums">{inr(r.total)} · {payState(r)}</span>
              </div>
              <p className="mt-1"><span className="font-medium">{r.legal_name ?? r.customer_name}</span> · {r.phone} · {idRef(r, false)}</p>
              {r.address && <p className="text-stone-600">{r.address}</p>}
              <p className="mt-1">{r.items}</p>
              <p className="text-stone-600">Gross {r.gross.toFixed(2)} g · net {r.net.toFixed(2)} g · pure gold {r.fine.toFixed(3)} g · {r.payments || "no payment recorded"} · staff {r.staff}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-stone-500">ID numbers are masked on screen and written in full in the CSV. Every view and download of this register is recorded.</p>
    </>
  );
}
