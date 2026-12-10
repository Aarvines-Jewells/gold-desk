import Link from "next/link";
import { createLot } from "@/app/books";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { listLots, stockSummary, ticketsForLot } from "@/lib/books-data";
import { viewStoreId } from "@/lib/scope";
import { inr, when } from "@/lib/format";

const STATUS = { open: "Open", dispatched: "Sent, payment awaited", settled: "Settled" } as const;

export default async function LotsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser(SENIOR);
  const storeId = await viewStoreId(user);
  const [{ error }, lots, free, stock] = await Promise.all([searchParams, listLots(storeId), ticketsForLot(undefined, storeId), stockSummary(storeId)]);
  const g = (n: number) => `${n.toFixed(3)} g`;
  const inHand = stock.unpaid + stock.loose + stock.open;
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Gold stock and lots</h1>
      <p className="mb-4 text-sm text-stone-600">Pure gold bought on signed tickets, from the counter to the refiner&apos;s payment. A lot is the gold from several paid tickets sent to one refiner or buyer.</p>
      <Notice error={error} />
      <section className="card mb-4">
        <h2 className="mb-2 font-semibold">Stock of pure gold</h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-5">
          <div><dt className="text-stone-500">Bought, not yet paid</dt><dd className="font-semibold tabular-nums">{g(stock.unpaid)}</dd></div>
          <div><dt className="text-stone-500">Paid, not in a lot</dt><dd className="font-semibold tabular-nums">{g(stock.loose)}</dd></div>
          <div><dt className="text-stone-500">In open lots</dt><dd className="font-semibold tabular-nums">{g(stock.open)}</dd></div>
          <div><dt className="text-stone-500">Sent, payment awaited</dt><dd className="font-semibold tabular-nums">{g(stock.dispatched)}</dd></div>
          <div><dt className="text-stone-500">Sold and settled</dt><dd className="font-semibold tabular-nums">{g(stock.settled)}</dd></div>
        </dl>
        <p className="mt-3 text-sm"><span className="font-semibold">In hand now: {g(inHand)}</span> (everything not yet sent out). Count the safe against this figure at the end of each day.</p>
      </section>

      <section className="card mb-4">
        <h2 className="mb-2 font-semibold">Start a lot</h2>
        {free.length === 0 ? (
          <p className="text-sm text-stone-500">No paid tickets are waiting. A ticket can go into a lot once it is paid in full.</p>
        ) : (
          <form action={createLot}>
            <ul className="mb-3 divide-y divide-stone-200 text-sm">
              {free.map((t) => (
                <li key={t.id} className="py-2">
                  <label className="flex items-start gap-2">
                    <input type="checkbox" name="ticket" value={t.id} defaultChecked className="mt-1 size-4" />
                    <span className="flex-1">
                      <span className="font-semibold">{t.number}</span> · {t.customer_name} · {when(t.signed_at)}
                      <span className="block text-stone-600 tabular-nums">{g(t.fine)} pure gold · paid {inr(t.total)}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <SubmitButton pendingText="Saving…">Create lot from the ticked tickets</SubmitButton>
          </form>
        )}
      </section>

      <section className="card">
        <h2 className="mb-2 font-semibold">Lots</h2>
        {lots.length === 0 ? <p className="text-sm text-stone-500">No lots yet.</p> : (
          <ul className="divide-y divide-stone-200 text-sm">
            {lots.map((l) => (
              <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                <span>
                  <Link className="font-semibold text-amber-800 underline" href={`/app/lots/${l.id}`}>{l.number}</Link> · {l.tickets} ticket{l.tickets === 1 ? "" : "s"} · {g(l.fine)}
                  {l.dispatch_to ? ` · ${l.dispatch_to}` : ""}
                </span>
                <span className="text-stone-600">{STATUS[l.status]}{l.status === "dispatched" ? ` since ${l.dispatch_date}` : l.status === "settled" ? ` ${l.payment_date}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
