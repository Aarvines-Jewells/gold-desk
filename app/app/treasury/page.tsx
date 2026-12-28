import { advanceTransfer, createHubLot, createTransfer, disburseTopup, requestTopup } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { TREASURY_DESK, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { listStores, viewStoreId } from "@/lib/scope";
import { storeCashState } from "@/lib/treasury";

export default async function TreasuryPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(TREASURY_DESK);
  const { error, saved } = await searchParams;
  const view = await viewStoreId(user);
  const stores = await listStores(true);
  const live = stores.filter((s) => !s.is_test);
  const floats = await Promise.all(live.filter((s) => !view || s.id === view).map(async (s) => ({ ...s, ...(await storeCashState(s.id)) })));
  const topups = await query<{ id: number; number: string; amount: number; status: string; store: string; reason: string }>(
    `select t.id, t.number, t.amount, t.status, s.name as store, t.reason from cash_topups t join stores s on s.id = t.store_id
      where ($1::int is null or t.store_id = $1) order by t.id desc limit 40`, [view],
  );
  const transfers = await query<{ id: number; number: string; kind: string; status: string; amount: number; fine_g: number; from_name: string; to_name: string; insured_value: number }>(
    `select x.id, x.number, x.kind, x.status, x.amount, x.fine_g::float8 as fine_g, a.name as from_name, b.name as to_name, x.insured_value
       from inter_transfers x join stores a on a.id = x.from_store join stores b on b.id = x.to_store
      where ($1::int is null or x.from_store = $1 or x.to_store = $1) order by x.id desc limit 40`, [view],
  );
  const lots = await query<{ id: number; number: string; store: string; fine: number }>(
    `select l.id, l.number, s.name as store, coalesce(sum(lt.fine),0)::float8 as fine
       from lots l join stores s on s.id = l.store_id left join lot_tickets lt on lt.lot_id = l.id
      where l.status = 'open' group by l.id, l.number, s.name order by l.id desc limit 40`,
  );
  const manifests = await query<{ number: string; insured_value: number; cap_alert: boolean; status: string }>(
    "select number, insured_value, cap_alert, status from transit_manifests order by id desc limit 20",
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Treasury</h1>
      <p className="mb-4 text-sm text-stone-600">Cash floats, HQ top-ups, inter-branch transfers, hub lots and transit manifests.</p>
      <Notice error={error} saved={saved} />
      <ul className="mb-4 grid gap-2 sm:grid-cols-2">
        {floats.map((f) => (
          <li key={f.id} className="card text-sm">
            <p className="font-semibold">{f.name}</p>
            <p>Cash book {inr(Math.round(f.cash))} · min {inr(f.min)} · max {inr(f.max)}</p>
            <p className={f.state === "ok" ? "text-green-800" : "text-red-800"}>Float {f.state}</p>
          </li>
        ))}
      </ul>
      <form action={requestTopup} className="card mb-4 grid gap-2 sm:grid-cols-3">
        <h2 className="font-semibold sm:col-span-3">Request HQ cash top-up</h2>
        {!view && (
          <select className="input sm:col-span-3" name="store_id" required>
            {live.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <input className="input" name="amount" type="number" min="1" placeholder="Amount Rs" required />
        <input className="input sm:col-span-2" name="reason" placeholder="Why the drawer needs cash" required />
        <SubmitButton className="btn" pendingText="Sending…">Request top-up</SubmitButton>
      </form>
      <h2 className="mb-2 font-semibold">Top-ups</h2>
      <ul className="mb-4 space-y-2 text-sm">
        {topups.map((t) => (
          <li key={t.id} className="card flex flex-wrap items-center justify-between gap-2">
            <span>{t.number} · {t.store} · {inr(t.amount)} · {t.status}<span className="block text-stone-500">{t.reason}</span></span>
            {t.status === "approved" && (user.role === "owner" || user.role === "treasury") && (
              <form action={disburseTopup}><input type="hidden" name="id" value={t.id} /><SubmitButton className="btn" pendingText="Posting…">Disburse</SubmitButton></form>
            )}
          </li>
        ))}
      </ul>
      <form action={createTransfer} className="card mb-4 grid gap-2 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Inter-branch transfer</h2>
        <select className="input" name="kind"><option value="cash">Cash</option><option value="gold">Gold</option></select>
        <select className="input" name="from_store">{stores.map((s) => <option key={s.id} value={s.id}>From {s.name}</option>)}</select>
        <select className="input" name="to_store">{stores.map((s) => <option key={s.id} value={s.id}>To {s.name}</option>)}</select>
        <input className="input" name="amount" type="number" placeholder="Cash Rs" />
        <input className="input" name="fine_g" type="number" step="0.001" placeholder="Fine gold g" />
        <input className="input" name="packets" type="number" placeholder="Packets" />
        <input className="input" name="runner_name" placeholder="Runner or armoured carrier" />
        <input className="input sm:col-span-2" name="note" placeholder="Note" />
        <SubmitButton className="btn" pendingText="Saving…">Create voucher</SubmitButton>
      </form>
      <ul className="mb-4 space-y-2 text-sm">
        {transfers.map((t) => (
          <li key={t.id} className="card">
            <p className="font-semibold">{t.number} · {t.kind} · {t.status}</p>
            <p>{t.from_name} → {t.to_name} · {t.kind === "cash" ? inr(t.amount) : `${t.fine_g} g`} · insured {inr(t.insured_value)}</p>
            {t.status === "draft" && <form action={advanceTransfer} className="mt-2"><input type="hidden" name="id" value={t.id} /><input type="hidden" name="step" value="dispatch" /><SubmitButton className="btn" pendingText="Saving…">Dispatch</SubmitButton></form>}
            {(t.status === "in_transit" || t.status === "dispatched") && (
              <form action={advanceTransfer} className="mt-2 grid gap-2 sm:grid-cols-3">
                <input type="hidden" name="id" value={t.id} /><input type="hidden" name="step" value="receive" />
                <input className="input" name="verified_amount" placeholder="Counted cash" />
                <input className="input" name="verified_fine" placeholder="Counted grams" />
                <SubmitButton className="btn" pendingText="Saving…">Receive and verify</SubmitButton>
              </form>
            )}
          </li>
        ))}
      </ul>
      <form action={createHubLot} className="card mb-4 grid gap-2">
        <h2 className="font-semibold">Hub lot pooling</h2>
        <select className="input" name="hub_store_id">{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <div className="grid gap-1 text-sm">{lots.map((l) => <label key={l.id} className="flex gap-2"><input type="checkbox" name="lot_id" value={l.id} />{l.number} · {l.store} · {Number(l.fine).toFixed(3)} g</label>)}</div>
        <input className="input" name="carrier" placeholder="Armoured carrier" />
        <input className="input" name="runner_name" placeholder="Runner" />
        <input className="input" name="vehicle" placeholder="Vehicle" />
        <SubmitButton className="btn" pendingText="Saving…">Pool into hub lot</SubmitButton>
      </form>
      <h2 className="mb-2 font-semibold">Transit manifests</h2>
      <ul className="space-y-2 text-sm">{manifests.map((m) => <li key={m.number} className="card">{m.number} · {inr(m.insured_value)} · {m.status}{m.cap_alert ? " · over insurance cap" : ""}</li>)}</ul>
    </>
  );
}
