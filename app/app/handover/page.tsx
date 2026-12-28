import { countersignHandover, startHandover } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export default async function HandoverPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const rows = await query<{ id: number; kind: string; drawer_cash: number; packet_count: number; from_name: string; to_name: string | null; from_user: number }>(
    `select h.id, h.kind, h.drawer_cash, h.packet_count, f.name as from_name, t.name as to_name, h.from_user
       from shift_handovers h join users f on f.id = h.from_user left join users t on t.id = h.to_user
      where h.day = $1::date and ($2::int is null or h.store_id = $2) order by h.id desc`,
    [todayIST(), storeId],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Shift handover</h1>
      <p className="mb-4 text-sm text-stone-600">Mid-day drawer and packet count, and two-person vault sign-off at close. The second person cannot be the first.</p>
      <Notice error={error} saved={saved} />
      {storeId && (
        <form action={startHandover} className="card mb-4 grid gap-2 sm:grid-cols-2">
          <select className="input" name="kind"><option value="midday">Mid-day handover</option><option value="eod_vault">EOD vault dual custody</option></select>
          <input className="input" name="drawer_cash" type="number" placeholder="Drawer cash Rs" required />
          <input className="input" name="packet_count" type="number" placeholder="Vault packets" required />
          <input className="input" name="note" placeholder="Note" />
          <SubmitButton className="btn" pendingText="Saving…">Sign as outgoing</SubmitButton>
        </form>
      )}
      <ul className="space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="card">
            <p>{r.kind} · cash {r.drawer_cash} · packets {r.packet_count}</p>
            <p>{r.from_name} → {r.to_name ?? "waiting for second sign-off"}</p>
            {!r.to_name && r.from_user !== user.id && (
              <form action={countersignHandover} className="mt-2"><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn" pendingText="Saving…">Countersign</SubmitButton></form>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
