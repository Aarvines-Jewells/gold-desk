import { createUser, saveBrand, setUserActive } from "@/app/actions";
import { Notice } from "@/components/Notice";
import { ROLES, requireUser } from "@/lib/auth";
import { getBrand } from "@/lib/data";
import { query } from "@/lib/db";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const me = await requireUser(["owner"]);
  const [{ error, saved }, brand, users] = await Promise.all([
    searchParams,
    getBrand(),
    query<{ id: number; name: string; email: string; role: string; active: boolean }>(
      "select id, name, email, role, active from users order by id",
    ),
  ]);
  return (
    <>
      <h1 className="mb-4 text-xl font-bold">Settings</h1>
      <Notice error={error} saved={saved} />
      <section className="card mb-4">
        <h2 className="mb-3 font-semibold">Business details (printed on the purchase voucher)</h2>
        <form action={saveBrand} className="grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="brandName">Trading name</label><input className="input" id="brandName" name="brandName" defaultValue={brand.brandName} required maxLength={60} /></div>
          <div><label className="label" htmlFor="legalName">Legal entity</label><input className="input" id="legalName" name="legalName" defaultValue={brand.legalName} maxLength={80} /></div>
          <div><label className="label" htmlFor="address">Address</label><input className="input" id="address" name="address" defaultValue={brand.address} maxLength={200} required /></div>
          <div><label className="label" htmlFor="phone">Phone</label><input className="input" id="phone" name="phone" defaultValue={brand.phone} maxLength={20} required /></div>
          <div><label className="label" htmlFor="gstin">GSTIN</label><input className="input uppercase" id="gstin" name="gstin" defaultValue={brand.gstin} maxLength={15} autoComplete="off" /></div>
          <div><label className="label" htmlFor="pan">Business PAN</label><input className="input uppercase" id="pan" name="pan" defaultValue={brand.pan} maxLength={10} autoComplete="off" /></div>
          <h3 className="mt-2 font-semibold sm:col-span-2">Limits (every change is recorded in the audit log)</h3>
          <div>
            <label className="label" htmlFor="cashLimit">Cash limit per customer per day (Rs)</label>
            <input className="input" id="cashLimit" name="cashLimit" type="number" min="0" step="1" defaultValue={brand.cashLimit} required />
            <p className="mt-1 text-xs text-stone-500">Counted across all of a customer&apos;s tickets in one day. Anything above it must go by UPI or bank transfer.</p>
          </div>
          <div>
            <label className="label" htmlFor="panGate">PAN needed above (Rs)</label>
            <input className="input" id="panGate" name="panGate" type="number" min="0" step="1" defaultValue={brand.panGate} required />
            <p className="mt-1 text-xs text-stone-500">Above this payout the ID must be a PAN or a Form 60 declaration.</p>
          </div>
          <div>
            <label className="label" htmlFor="varianceLimit">Melt loss needing approval (% of pure gold)</label>
            <input className="input" id="varianceLimit" name="varianceLimit" type="number" min="0" max="100" step="0.1" defaultValue={brand.varianceLimit} required />
            <p className="mt-1 text-xs text-stone-500">A bigger fall from estimate to melt result needs the owner or a manager before the customer signs.</p>
          </div>
          <div>
            <label className="label" htmlFor="pmlaCash">Cash reporting threshold per customer (Rs)</label>
            <input className="input" id="pmlaCash" name="pmlaCash" type="number" min="0" step="1" defaultValue={brand.pmlaCash} required />
            <p className="mt-1 text-xs text-stone-500">A warning is raised when total cash to one customer reaches this.</p>
          </div>
          <div className="sm:col-span-2"><button className="btn">Save</button></div>
        </form>
      </section>
      <section className="card">
        <h2 className="mb-3 font-semibold">Staff</h2>
        <div className="mb-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-stone-200"><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th" /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-stone-100">
                <td className="td">{u.name}</td><td className="td">{u.email}</td><td className="td">{u.role}{u.active ? "" : " (deactivated)"}</td>
                <td className="td">
                  {u.id !== me.id && (
                    <form action={setUserActive}>
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="active" value={u.active ? "0" : "1"} />
                      <button className="text-sm text-amber-800 underline">{u.active ? "Deactivate" : "Reactivate"}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <form action={createUser} className="grid gap-3 sm:grid-cols-4">
          <div><label className="label" htmlFor="name">Name</label><input className="input" id="name" name="name" required /></div>
          <div><label className="label" htmlFor="email">Email</label><input className="input" id="email" name="email" type="email" required /></div>
          <div><label className="label" htmlFor="role">Role</label><select className="input" id="role" name="role" defaultValue="counter">{ROLES.map((r) => <option key={r}>{r}</option>)}</select></div>
          <div><label className="label" htmlFor="password">Password (10+ characters)</label><input className="input" id="password" name="password" type="password" minLength={10} autoComplete="new-password" required /></div>
          <div className="sm:col-span-4"><button className="btn">Add staff member</button></div>
        </form>
      </section>
    </>
  );
}
