import { addHedge, closeHedge, saveManualBullion, syncBullionNow } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { latestBullion } from "@/lib/bullion";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { hedgeCoverPct, mtmExposure, unhedgedGrams } from "@/lib/hedge-rules";
import { todayIST } from "@/lib/rules";

export default async function HedgePage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  await requireUser(["owner", "treasury"]);
  const { error, saved } = await searchParams;
  const tick = await latestBullion();
  const [stock] = await query<{ in_hand: number; transit: number; refinery: number }>(
    `select
       (select coalesce(sum(lt.fine),0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id where l.status = 'open') as in_hand,
       (select coalesce(sum(fine_g),0)::float8 from inter_transfers where kind = 'gold' and status in ('dispatched','in_transit')) as transit,
       (select coalesce(sum(lt.fine),0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id where l.status = 'dispatched') as refinery`,
  );
  const hedges = await query<{ id: number; side: string; fine_g: number; rate: number; counterparty: string; status: string; trade_on: string }>(
    "select id, side, fine_g::float8 as fine_g, rate::float8 as rate, counterparty, status, trade_on::text from hedge_positions order by id desc",
  );
  const shortG = hedges.filter((h) => h.status === "open" && h.side === "short").reduce((s, h) => s + h.fine_g, 0);
  const longG = hedges.filter((h) => h.status === "open" && h.side === "long").reduce((s, h) => s + h.fine_g, 0);
  const unhedged = unhedgedGrams(Number(stock?.in_hand ?? 0), Number(stock?.transit ?? 0), Number(stock?.refinery ?? 0), shortG, longG);
  const [book] = await query<{ rate: number }>("select (config->>'marketRate')::float8 as rate from rate_snapshots order by id desc limit 1");
  const mtm = mtmExposure(unhedged, tick?.rate ?? Number(book?.rate ?? 0), Number(book?.rate ?? 0));
  const stockG = Number(stock?.in_hand ?? 0) + Number(stock?.transit ?? 0) + Number(stock?.refinery ?? 0);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Gold price risk</h1>
      <p className="mb-4 text-sm text-stone-600">Live bullion feed with a manual fallback, unhedged fine-gold mark-to-market, and the forward hedge ledger.</p>
      <Notice error={error} saved={saved} />
      <ul className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 text-sm">
        <li className="card"><p className="text-xs text-stone-500">Live rate</p><p className="font-semibold">{tick ? `${inr(tick.rate)} · ${tick.source}` : "Manual board"}</p></li>
        <li className="card"><p className="text-xs text-stone-500">Unhedged</p><p className="font-semibold">{unhedged.toFixed(3)} g</p></li>
        <li className="card"><p className="text-xs text-stone-500">MTM vs board</p><p className="font-semibold">{inr(mtm.mtm)}</p></li>
        <li className="card"><p className="text-xs text-stone-500">Hedge cover</p><p className="font-semibold">{hedgeCoverPct(stockG, shortG)}%</p></li>
      </ul>
      <form action={syncBullionNow} className="mb-3"><SubmitButton className="btn-ghost" pendingText="Syncing…">Sync IBJA / MCX feed</SubmitButton></form>
      <form action={saveManualBullion} className="card mb-4 grid gap-2 sm:grid-cols-3">
        <input className="input" name="rate" type="number" step="0.01" placeholder="Manual 24K Rs/g" required />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="push" /> Push this rate to every branch board</label>
        <SubmitButton className="btn" pendingText="Saving…">Save rate</SubmitButton>
      </form>
      <form action={addHedge} className="card mb-4 grid gap-2 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">New hedge</h2>
        <select className="input" name="side"><option value="short">Short (sold forward)</option><option value="long">Long</option></select>
        <input className="input" name="fine_g" type="number" step="0.001" placeholder="Fine grams" required />
        <input className="input" name="rate" type="number" step="0.01" placeholder="Hedge rate" required />
        <input className="input" name="counterparty" placeholder="Counterparty" />
        <input className="input" name="trade_on" type="date" defaultValue={todayIST()} />
        <input className="input" name="settle_on" type="date" />
        <input className="input sm:col-span-2" name="note" placeholder="Note" />
        <SubmitButton className="btn" pendingText="Saving…">Record hedge</SubmitButton>
      </form>
      <ul className="space-y-2 text-sm">
        {hedges.map((h) => (
          <li key={h.id} className="card flex justify-between gap-2">
            <span>{h.trade_on} · {h.side} {h.fine_g} g @ {inr(h.rate)} · {h.counterparty} · {h.status}</span>
            {h.status === "open" && <form action={closeHedge}><input type="hidden" name="id" value={h.id} /><button className="btn-ghost">Close</button></form>}
          </li>
        ))}
      </ul>
    </>
  );
}
