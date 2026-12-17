import Link from "next/link";
import { recordSettlement, savePartner } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export default async function DispatchPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(SENIOR);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const day = todayIST();
  const [partners, jobs, ageing] = await Promise.all([
    query<{ id: number; kind: string; name: string; gstin: string | null; phone: string; preferred: boolean; active: boolean }>(
      "select id, kind, name, gstin, phone, preferred, active from partners order by active desc, preferred desc, name",
    ),
    query<{ id: number; number: string; status: string; store: string; partner: string | null; pickup_date: string; assignee: string | null }>(
      `select d.id, d.number, d.status, s.name as store, p.name as partner, d.pickup_date::text, u.name as assignee
         from dispatches d join stores s on s.id = d.store_id
         left join partners p on p.id = d.partner_id
         left join users u on u.id = d.assigned_to
        where ($1::int is null or d.store_id = $1)
        order by d.id desc limit 30`,
      [storeId],
    ),
    query<{ id: number; number: string; dispatch_date: string; name: string; fine: number; sale: number | null; age: number }>(
      `select l.id, l.number, l.dispatch_date::text, coalesce(l.dispatch_to, 'Not named') as name,
              (select coalesce(sum(fine),0)::float8 from lot_tickets lt where lt.lot_id = l.id) as fine,
              l.sale_value::float8 as sale,
              ($2::date - l.dispatch_date) as age
         from lots l
        where l.status = 'dispatched' and l.dispatch_date is not null and ($1::int is null or l.store_id = $1)
        order by l.dispatch_date`,
      [storeId, day],
    ),
  ]);
  const bucket = (age: number) => age <= 7 ? "0–7 days" : age <= 14 ? "8–14 days" : age <= 30 ? "15–30 days" : "Over 30 days";
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Dispatch and settlement</h1>
      <p className="mb-4 text-sm text-stone-600">The morning job creates a pickup for every store that has gold ready. Hand-over is signed at the store and again at the refiner. TDS and TCS are stored for your CA to confirm before you file.</p>
      <Notice error={error} saved={saved} />
      <h2 className="mb-2 font-semibold">Pickups</h2>
      <ul className="mb-4 space-y-2">
        {jobs.length === 0 && <li className="card text-sm text-stone-500">No pickups yet. The daily job runs at 9:00 IST, or ask the owner to set CRON_SECRET and call it once.</li>}
        {jobs.map((j) => (
          <li key={j.id}>
            <Link href={`/app/dispatch/${j.id}`} className="card block">
              <span className="font-semibold text-amber-800">{j.number}</span>
              <span className="mt-1 block text-sm">{j.store} · {j.status} · {j.pickup_date} · {j.assignee ?? "nobody assigned"} · {j.partner ?? "refiner not chosen"}</span>
            </Link>
          </li>
        ))}
      </ul>
      <h2 className="mb-2 font-semibold">Money still due from refiners</h2>
      <ul className="mb-4 space-y-2">
        {ageing.length === 0 && <li className="card text-sm text-stone-500">Nothing is waiting on a refiner.</li>}
        {ageing.map((l) => (
          <li key={l.id} className="card text-sm">
            <p className="font-semibold">{l.number} · {l.name}</p>
            <p>{Number(l.fine).toFixed(3)} g sent {l.dispatch_date} · {bucket(Number(l.age))} · {l.sale ? inr(Number(l.sale)) : "sale value not entered"}</p>
            <form action={recordSettlement} className="mt-2 grid grid-cols-2 gap-2">
              <input type="hidden" name="lot_id" value={l.id} />
              <label className="text-xs">Fine gold credited (g)<input className="input" name="fine_gold" inputMode="decimal" required /></label>
              <label className="text-xs">Rate Rs/g<input className="input" name="rate" inputMode="decimal" /></label>
              <label className="text-xs">Taxable value<input className="input" name="taxable" inputMode="decimal" required /></label>
              <label className="text-xs">GST (3%)<input className="input" name="gst" inputMode="decimal" required /></label>
              <label className="text-xs">TDS [CA]<input className="input" name="tds" inputMode="decimal" defaultValue="0" /></label>
              <label className="text-xs">TCS [CA]<input className="input" name="tcs" inputMode="decimal" defaultValue="0" /></label>
              <label className="text-xs">Charges deducted<input className="input" name="charges" inputMode="decimal" defaultValue="0" /></label>
              <label className="text-xs">Amount received<input className="input" name="received" inputMode="decimal" required /></label>
              <label className="text-xs">UTR<input className="input" name="utr" /></label>
              <label className="text-xs">Date received<input className="input" name="received_on" type="date" required defaultValue={day} /></label>
              <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Record settlement</SubmitButton></div>
            </form>
          </li>
        ))}
      </ul>
      <h2 className="mb-2 font-semibold">Refiners and dealers</h2>
      <ul className="mb-4 space-y-2 text-sm">
        {partners.map((p) => (
          <li key={p.id} className="card">
            <span className="font-semibold">{p.name}</span> · {p.kind}{p.preferred ? " · preferred" : ""}{p.gstin ? ` · ${p.gstin}` : ""}{p.phone ? ` · ${p.phone}` : ""}
          </li>
        ))}
      </ul>
      <form action={savePartner} className="card space-y-3">
        <h2 className="font-semibold">Add a refiner or dealer</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">Kind
            <select className="input" name="kind"><option value="refiner">Refiner</option><option value="dealer">Dealer</option></select>
          </label>
          <label className="text-xs">Name<input className="input" name="name" required /></label>
          <label className="text-xs">GSTIN<input className="input uppercase" name="gstin" /></label>
          <label className="text-xs">State code<input className="input" name="state_code" defaultValue="06" /></label>
          <label className="text-xs col-span-2">Address<input className="input" name="address" /></label>
          <label className="text-xs">Phone<input className="input" name="phone" /></label>
          <label className="text-xs">Email<input className="input" name="email" type="email" /></label>
          <label className="text-xs">Bank<input className="input" name="bank_name" /></label>
          <label className="text-xs">Account<input className="input" name="account_no" /></label>
          <label className="text-xs">IFSC<input className="input uppercase" name="ifsc" /></label>
          <label className="text-xs">Terms<input className="input" name="terms" /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="preferred" className="size-4" /> Preferred refiner for the morning pickup</label>
        <SubmitButton className="btn" pendingText="Saving…">Save</SubmitButton>
      </form>
    </>
  );
}
