import Link from "next/link";
import { saveStoreSecurity } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { listStores } from "@/lib/scope";

export default async function StoresPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireUser(["owner"]);
  const { saved, error } = await searchParams;
  const stores = await listStores(true);
  const extra = await query<{
    id: number; cash_min: number; cash_max: number; ip_allowlist: string; geofence_m: number; insurance_cap: number;
    franchise: boolean; royalty_bps: number; hq_rate_guard_bps: number; google_review_url: string; is_hub: boolean; legal_name: string;
    geofence_lat: number | null; geofence_lng: number | null;
  }>("select id, cash_min, cash_max, ip_allowlist, geofence_m, insurance_cap, franchise, royalty_bps, hq_rate_guard_bps, google_review_url, is_hub, legal_name, geofence_lat, geofence_lng from stores");
  const byId = new Map(extra.map((e) => [e.id, e]));
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Stores</h1>
        <Link className="btn" href="/app/stores/new">Launch a store</Link>
      </div>
      <Notice saved={saved} error={error} />
      <ul className="space-y-4">
        {stores.map((s) => {
          const x = byId.get(s.id);
          return (
            <li key={s.id} className="card">
              <p className="font-semibold">{s.is_test ? "TEST · " : ""}{s.name}</p>
              <p className="text-sm text-stone-600">{s.code} · {s.city || "No city"} {s.pincode} · {s.gstin || "GSTIN not set"} · vouchers {s.voucher_prefix}</p>
              <p className="text-sm text-stone-600">{s.address}</p>
              {!s.active && <p className="text-sm text-red-700">Inactive</p>}
              {x && (
                <form action={saveStoreSecurity} className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input type="hidden" name="store_id" value={s.id} />
                  <label className="text-xs">Legal entity<input className="input" name="legal_name" defaultValue={x.legal_name} /></label>
                  <label className="text-xs">IP allowlist<input className="input" name="ip_allowlist" defaultValue={x.ip_allowlist} placeholder="blank = any network" /></label>
                  <label className="text-xs">Cash min Rs<input className="input" name="cash_min" type="number" defaultValue={x.cash_min} /></label>
                  <label className="text-xs">Cash max Rs<input className="input" name="cash_max" type="number" defaultValue={x.cash_max} /></label>
                  <label className="text-xs">Geofence lat<input className="input" name="geofence_lat" defaultValue={x.geofence_lat ?? ""} /></label>
                  <label className="text-xs">Geofence lng<input className="input" name="geofence_lng" defaultValue={x.geofence_lng ?? ""} /></label>
                  <label className="text-xs">Geofence metres (0 = off)<input className="input" name="geofence_m" type="number" defaultValue={x.geofence_m} /></label>
                  <label className="text-xs">Insurance cap Rs<input className="input" name="insurance_cap" type="number" defaultValue={x.insurance_cap} /></label>
                  <label className="text-xs">Royalty bps<input className="input" name="royalty_bps" type="number" defaultValue={x.royalty_bps} /></label>
                  <label className="text-xs">HQ rate guard bps<input className="input" name="hq_rate_guard_bps" type="number" defaultValue={x.hq_rate_guard_bps} /></label>
                  <label className="text-xs sm:col-span-2">Google review URL<input className="input" name="google_review_url" defaultValue={x.google_review_url} /></label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="franchise" defaultChecked={x.franchise} /> Franchise / partner store</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_hub" defaultChecked={x.is_hub} /> Hub store</label>
                  <SubmitButton className="btn sm:col-span-2" pendingText="Saving…">Save store controls</SubmitButton>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
