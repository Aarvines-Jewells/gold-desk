import { bookAppointment, savePincodeRoute } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { listStores } from "@/lib/scope";
import { when } from "@/lib/format";

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { error, saved } = await searchParams;
  const stores = await listStores();
  const rows = await query<{ id: number; name: string; phone: string; slot_at: Date; address: string; status: string; store: string }>(
    `select a.id, a.name, a.phone, a.slot_at, a.address, a.status, s.name as store
       from appointments a join stores s on s.id = a.store_id order by a.slot_at desc limit 40`,
  );
  const routes = await query<{ pincode: string; store: string }>("select r.pincode, s.name as store from pincode_routes r join stores s on s.id = r.store_id order by r.pincode");
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Doorstep appointments</h1>
      <p className="mb-4 text-sm text-stone-600">Book a slot. A PIN code can route the visit to the right branch.</p>
      <Notice error={error} saved={saved} />
      <form action={bookAppointment} className="card mb-4 grid gap-2 sm:grid-cols-2">
        <input className="input" name="name" placeholder="Name" required />
        <input className="input" name="phone" placeholder="Mobile" required />
        <input className="input" name="pincode" placeholder="PIN" />
        <input className="input" name="slot_at" type="datetime-local" required />
        <input className="input sm:col-span-2" name="address" placeholder="Address" />
        <SubmitButton className="btn" pendingText="Saving…">Book slot</SubmitButton>
      </form>
      {user.role === "owner" && (
        <form action={savePincodeRoute} className="card mb-4 grid gap-2 sm:grid-cols-3">
          <input className="input" name="pincode" placeholder="PIN" required />
          <select className="input" name="store_id">{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <SubmitButton className="btn-ghost" pendingText="Saving…">Save route</SubmitButton>
        </form>
      )}
      <ul className="mb-4 space-y-2 text-sm">{rows.map((r) => <li key={r.id} className="card">{when(r.slot_at)} · {r.name} · {r.store} · {r.status}<span className="block text-stone-500">{r.address}</span></li>)}</ul>
      <ul className="text-sm text-stone-600">{routes.map((r) => <li key={r.pincode}>{r.pincode} → {r.store}</li>)}</ul>
    </>
  );
}
