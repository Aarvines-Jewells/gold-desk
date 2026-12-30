import { mapUserStores } from "@/app/hq";
import { saveTrackingNumber } from "@/app/os";
import { channelLabel, EXPLICIT_CHANNELS } from "@/lib/channels";
import { createUser, saveBrand, setUserActive } from "@/app/actions";
import { addDevice, recordXrfCheck, setDeviceActive } from "@/app/compliance";
import { purgeExpired, saveCompliance } from "@/app/police";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { ROLE_LABEL } from "@/lib/rbac";
import { ROLES, requireUser } from "@/lib/auth";
import { getBrand, getCompliance, listDevices } from "@/lib/data";
import { listStores, viewStoreId } from "@/lib/scope";
import { scaleUsable, todayIST, xrfUsable } from "@/lib/rules";
import { query } from "@/lib/db";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const me = await requireUser(["owner"]);
  const today = todayIST();
  const [{ error, saved }, brand, policy, users, devices, stores] = await Promise.all([
    searchParams,
    getBrand(),
    getCompliance(),
    query<{ id: number; name: string; email: string; role: string; active: boolean }>(
      "select id, name, email, role, active from users order by id",
    ),
    listDevices(await viewStoreId(me)),
    listStores(true),
  ]);
  return (
    <>
      <h1 className="mb-4 text-xl font-bold">Settings</h1>
      <Notice error={error} saved={saved} />
      <section className="card mb-4">
        <h2 className="mb-1 font-semibold">Call tracking numbers</h2>
        <p className="mb-3 text-xs text-stone-500">Each virtual number belongs to one branch and one marketing source. The same list is on Marketing.</p>
        <form action={saveTrackingNumber} className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs">Virtual number<input className="input" name="phone" required inputMode="tel" /></label>
          <label className="text-xs">Branch
            <select className="input" name="store_id">{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <label className="text-xs">Channel
            <select className="input" name="channel">{EXPLICIT_CHANNELS.map((c) => <option key={c} value={c}>{channelLabel(c)}</option>)}</select>
          </label>
          <label className="text-xs">Campaign label<input className="input" name="campaign_label" /></label>
          <div className="sm:col-span-2"><SubmitButton className="btn" pendingText="Saving…">Save tracking number</SubmitButton></div>
        </form>
      </section>
      <section className="card mb-4">
        <h2 className="mb-1 font-semibold">Stolen-gold checks</h2>
        <p className="mb-3 text-xs text-stone-500">Ordinary purchases are melted the same day. A flagged ticket waits before melting and before a refiner lot. That wait is a shop setting, not a law. Retention years are for your CA to confirm. Aadhaar is never stored beyond the last 4 digits.</p>
        <form action={saveCompliance} className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="holdAll" className="mt-1 size-4" defaultChecked={policy.holdAll} />
            <span>Hold every ticket, not only flagged ones. Leave this off for same-day melting.</span>
          </label>
          {([
            ["holdDays", "Days a flagged ticket waits before melt and before a refiner lot", policy.holdDays],
            ["sales30", "Sales in 30 days that force a review", policy.sales30],
            ["sales90", "Sales in 90 days that force a review", policy.sales90],
            ["cashDays7", "Cash days in 7 days that force a review", policy.cashDays7],
            ["nearCapPct", "Near the cash cap, percent", policy.nearCapPct],
            ["nearCapTimes", "Times near the cap that force a review", policy.nearCapTimes],
            ["smallPieces", "Small pieces that force a review", policy.smallPieces],
            ["smallGrams", "A piece is small below (grams)", policy.smallGrams],
            ["booksYears", "Keep the books (years)", policy.booksYears],
            ["pmlaYears", "Keep PMLA-style records (years)", policy.pmlaYears],
            ["pmlaWarn", "Monthly cash warning (Rs)", policy.pmlaWarn],
            ["pmlaAlert", "Monthly cash alert (Rs)", policy.pmlaAlert],
          ] as [string, string, number][]).map(([name, label, value]) => (
            <div key={name}>
              <label className="label" htmlFor={name}>{label}</label>
              <input className="input" id={name} name={name} type="number" step="1" defaultValue={value} required />
            </div>
          ))}
          <div className="sm:col-span-2"><SubmitButton pendingText="Saving…">Save these checks</SubmitButton></div>
        </form>
        <form action={purgeExpired} className="mt-4 flex gap-2">
          <input className="input" name="confirm" placeholder="Type PURGE to anonymise old records" />
          <SubmitButton className="btn-ghost" pendingText="Working…">Anonymise records past the retention period</SubmitButton>
        </form>
      </section>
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
            <p className="mt-1 text-xs text-stone-500">Above this payout the ID must be a PAN or a Form 97 declaration.</p>
          </div>
          <div>
            <label className="label" htmlFor="varianceLimit">Melt loss needing approval (% of pure gold)</label>
            <input className="input" id="varianceLimit" name="varianceLimit" type="number" min="0" max="100" step="0.1" defaultValue={brand.varianceLimit} required />
            <p className="mt-1 text-xs text-stone-500">A bigger fall from estimate to melt result needs the owner or a manager before the customer signs.</p>
          </div>
          <div>
            <label className="label" htmlFor="weighSpread">Two weighings may differ by (g)</label>
            <input className="input" id="weighSpread" name="weighSpread" type="number" min="0" max="5" step="0.001" defaultValue={brand.weighSpread} required />
            <p className="mt-1 text-xs text-stone-500">A bigger gap is refused and the item must be weighed again.</p>
          </div>
          <div>
            <label className="label" htmlFor="readingSpread">Purity readings flagged when apart by (points)</label>
            <input className="input" id="readingSpread" name="readingSpread" type="number" min="0" max="100" step="0.1" defaultValue={brand.readingSpread} required />
            <p className="mt-1 text-xs text-stone-500">Readings on one item further apart than this are marked for a re-test.</p>
          </div>
          <div>
            <label className="label" htmlFor="pmlaCash">Cash reporting threshold per customer (Rs)</label>
            <input className="input" id="pmlaCash" name="pmlaCash" type="number" min="0" step="1" defaultValue={brand.pmlaCash} required />
            <p className="mt-1 text-xs text-stone-500">A warning is raised when total cash to one customer reaches this.</p>
          </div>
          <div>
            <label className="label" htmlFor="holdHours">Rate hold (hours)</label>
            <input className="input" id="holdHours" name="holdHours" type="number" min="0" max="72" step="1" defaultValue={brand.holdHours} required />
            <p className="mt-1 text-xs text-stone-500">A customer can keep today&apos;s rates on a draft ticket for this long, once. If the market rises meanwhile you still buy at the held rate. 0 switches it off.</p>
          </div>
          <div>
            <label className="label" htmlFor="extraTestValue">Extra tests needed from (Rs per item)</label>
            <input className="input" id="extraTestValue" name="extraTestValue" type="number" min="0" step="1" defaultValue={brand.extraTestValue} required />
            <p className="mt-1 text-xs text-stone-500">An item quoted at or above this needs two XRF points and a density or cut test before the customer can sign. 0 switches it off.</p>
          </div>
          <div>
            <label className="label" htmlFor="meltFee">Melting charge on refusal (Rs)</label>
            <input className="input" id="meltFee" name="meltFee" type="number" min="0" max="100000" step="1" defaultValue={brand.meltFee} required />
            <p className="mt-1 text-xs text-stone-500">Charged only if the customer refuses the final payout after melting. It is written into the estimate the customer signs. Ask your lawyer before using it. 0: no charge.</p>
          </div>
          <h3 className="mt-2 font-semibold sm:col-span-2">GST invoices</h3>
          <div>
            <label className="label" htmlFor="gstRate">GST rate on sales (%)</label>
            <input className="input" id="gstRate" name="gstRate" type="number" min="0" max="28" step="0.01" defaultValue={brand.gstRate} required />
          </div>
          <div>
            <label className="label" htmlFor="invoicePrefix">Invoice number prefix</label>
            <input className="input uppercase" id="invoicePrefix" name="invoicePrefix" defaultValue={brand.invoicePrefix} maxLength={6} required />
            <p className="mt-1 text-xs text-stone-500">Numbers run as {brand.invoicePrefix}/26-27/0001 and restart each April.</p>
          </div>
          <div>
            <label className="label" htmlFor="hsnBullion">HSN for melted gold sold to a refiner</label>
            <input className="input" id="hsnBullion" name="hsnBullion" inputMode="numeric" defaultValue={brand.hsnBullion} maxLength={8} required />
          </div>
          <div>
            <label className="label" htmlFor="hsnJewellery">HSN for new jewellery</label>
            <input className="input" id="hsnJewellery" name="hsnJewellery" inputMode="numeric" defaultValue={brand.hsnJewellery} maxLength={8} required />
          </div>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="gstConfirmed" defaultChecked={brand.gstConfirmed} className="mt-1 size-4" />
            <span>
              My CA has confirmed the GST treatment: no GST on buying old gold from an individual, {brand.gstRate}% on the full value when melted gold is sold,
              and {brand.gstRate}% on the full value of new jewellery in an exchange with the old gold taken off afterwards. Invoices cannot be issued until this is ticked.
            </span>
          </label>
          <div className="sm:col-span-2"><button className="btn">Save</button></div>
        </form>
      </section>
      <section className="card mb-4" id="devices">
        <h2 className="mb-1 font-semibold">Scales and XRF machines</h2>
        <p className="mb-3 text-sm text-stone-600">
          Once a scale is registered here, every item must be weighed on a scale whose verification certificate is in date. An XRF machine can be used once a calibration check that passed is recorded.
        </p>
        {devices.length > 0 && (
          <ul className="mb-4 space-y-2 text-sm">
            {devices.map((d) => {
              const ok = d.kind === "scale" ? scaleUsable(d, today) : xrfUsable(d);
              return (
                <li key={d.id} className={`rounded-lg border border-stone-200 p-3 ${d.active ? "" : "text-stone-500"}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p>
                      <span className="font-semibold">{d.label}</span> · {d.kind === "scale" ? `scale, class ${d.accuracy_class}, ${d.location}` : "XRF machine"}{" "}
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ok ? "bg-green-100 text-green-900" : "bg-red-100 text-red-900"}`}>
                        {!d.active ? "switched off" : ok ? "in use" : d.kind === "scale" ? "certificate lapsed" : "needs a passed check"}
                      </span>
                    </p>
                    <form action={setDeviceActive}>
                      <input type="hidden" name="id" value={d.id} />
                      <input type="hidden" name="active" value={d.active ? "0" : "1"} />
                      <button className="text-sm text-amber-800 underline">{d.active ? "Switch off" : "Switch on"}</button>
                    </form>
                  </div>
                  {d.kind === "scale" ? (
                    <p className="text-stone-600">Certificate {d.certificate_no} · verified {d.verified_on} · valid until {d.valid_until}</p>
                  ) : (
                    <>
                      <p className="text-stone-600">{d.last_check_on ? `Last calibration check ${d.last_check_on}: ${d.check_passed ? "passed" : "failed"}` : "No calibration check recorded"}</p>
                      {d.active && (
                        <form action={recordXrfCheck} className="mt-2 flex flex-wrap items-end gap-2">
                          <input type="hidden" name="id" value={d.id} />
                          <div><label className="label" htmlFor={`co${d.id}`}>Check done on</label><input className="input" id={`co${d.id}`} name="check_on" type="date" defaultValue={today} max={today} required /></div>
                          <div><label className="label" htmlFor={`cr${d.id}`}>Result</label><select className="input" id={`cr${d.id}`} name="result"><option value="pass">Passed</option><option value="fail">Failed</option></select></div>
                          <button className="btn-ghost">Record check</button>
                        </form>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          <form action={addDevice} className="grid gap-3 rounded-lg border border-stone-200 p-3 sm:grid-cols-2">
            <input type="hidden" name="kind" value="scale" />
            <h3 className="font-semibold sm:col-span-2">Add a scale</h3>
            <div><label className="label" htmlFor="s_label">Name</label><input className="input" id="s_label" name="label" required maxLength={60} placeholder="Counter scale 1" /></div>
            <div><label className="label" htmlFor="s_class">Accuracy class</label><select className="input" id="s_class" name="accuracy_class" defaultValue="II"><option value="I">Class I</option><option value="II">Class II</option></select></div>
            <div><label className="label" htmlFor="s_cert">Certificate number</label><input className="input" id="s_cert" name="certificate_no" required maxLength={60} /></div>
            <div><label className="label" htmlFor="s_loc">Used</label><select className="input" id="s_loc" name="location" defaultValue="shop"><option value="shop">At the shop</option><option value="portable">Portable, for doorstep visits</option></select></div>
            <div><label className="label" htmlFor="s_on">Verified on</label><input className="input" id="s_on" name="verified_on" type="date" required /></div>
            <div><label className="label" htmlFor="s_until">Valid until</label><input className="input" id="s_until" name="valid_until" type="date" required /></div>
            <div className="sm:col-span-2"><button className="btn-ghost">Add scale</button></div>
          </form>
          <form action={addDevice} className="grid content-start gap-3 rounded-lg border border-stone-200 p-3">
            <input type="hidden" name="kind" value="xrf" />
            <h3 className="font-semibold">Add an XRF machine</h3>
            <div><label className="label" htmlFor="x_label">Name</label><input className="input" id="x_label" name="label" required maxLength={60} placeholder="XRF counter" /></div>
            <div><button className="btn-ghost">Add XRF machine</button></div>
          </form>
        </div>
      </section>
      <section className="card">
        <h2 className="mb-3 font-semibold">Staff</h2>
        <ul className="mb-4 divide-y divide-stone-200 text-sm sm:hidden">
          {users.map((u) => (
            <li key={u.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block font-medium">{u.name} <span className="font-normal text-stone-500">· {ROLE_LABEL[u.role as keyof typeof ROLE_LABEL] ?? u.role}{u.active ? "" : " (deactivated)"}</span></span>
                <span className="block break-all text-stone-600">{u.email}</span>
              </span>
              {u.id !== me.id && (
                <form action={setUserActive} className="shrink-0">
                  <input type="hidden" name="id" value={u.id} />
                  <input type="hidden" name="active" value={u.active ? "0" : "1"} />
                  <button className="btn-ghost">{u.active ? "Deactivate" : "Reactivate"}</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <div className="mb-4 hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead className="border-b border-stone-200"><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th" /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-stone-100">
                <td className="td">{u.name}</td><td className="td">{u.email}</td><td className="td">{ROLE_LABEL[u.role as keyof typeof ROLE_LABEL] ?? u.role}{u.active ? "" : " (deactivated)"}</td>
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
          <div><label className="label" htmlFor="role">Role</label><select className="input" id="role" name="role" defaultValue="counter">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></div>
          <div><label className="label" htmlFor="password">Password (10+ characters)</label><input className="input" id="password" name="password" type="password" minLength={10} autoComplete="new-password" required /></div>
          <div className="sm:col-span-4"><button className="btn">Add staff member</button></div>
        </form>
        <h3 className="mb-2 mt-4 font-semibold">Area manager store access</h3>
        {stores.length > 0 && users.filter((u) => u.role === "area_manager" || u.role === "treasury" || u.role === "compliance" || u.role === "marketing" || u.role === "hr").map((u) => (
          <form key={u.id} action={mapUserStores} className="mb-3 rounded-lg border border-stone-200 p-3 text-sm">
            <input type="hidden" name="user_id" value={u.id} />
            <p className="mb-2 font-medium">{u.name} · {u.role}</p>
            <div className="grid gap-1">{stores.map((s) => <label key={s.id} className="flex gap-2"><input type="checkbox" name="store_id" value={s.id} />{s.name}</label>)}</div>
            <button className="btn-ghost mt-2">Save stores</button>
          </form>
        ))}
      </section>
    </>
  );
}
