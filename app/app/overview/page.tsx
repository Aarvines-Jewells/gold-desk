import Link from "next/link";
import { saveFounderTarget, sendOwnerEodSnapshot } from "@/app/overview-actions";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { channelLabel } from "@/lib/channels";
import { inr } from "@/lib/format";
import { loadOverview } from "@/lib/overview-data";
import { OVERVIEW_LINKS, type CompareCard } from "@/lib/overview-rules";
import { viewStoreId } from "@/lib/scope";

function show(card: CompareCard, n: number) {
  if (card.unit === "inr") return inr(n);
  if (card.unit === "g") return `${n.toFixed(3)} g`;
  if (card.unit === "pct") return `${n.toFixed(1)}%`;
  return String(Math.round(n * 1000) / 1000);
}

function Cards({ title, cards, extra }: { title: string; cards: CompareCard[]; extra?: Record<string, string> }) {
  return (
    <section className="mb-5">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {cards.map((c) => (
          <li key={c.key} className="card p-3">
            <p className="text-xs text-stone-500">{c.label}{extra?.[c.key] ? ` · ${extra[c.key]}` : ""}</p>
            <dl className="mt-1 grid grid-cols-4 gap-1 text-sm">
              <div><dt className="text-[11px] text-stone-500">Today</dt><dd className="font-semibold tabular-nums">{show(c, c.today)}</dd></div>
              <div><dt className="text-[11px] text-stone-500">Yesterday</dt><dd className="tabular-nums">{show(c, c.yesterday)}</dd></div>
              <div><dt className="text-[11px] text-stone-500">MTD</dt><dd className="tabular-nums">{show(c, c.mtd)}</dd></div>
              <div><dt className="text-[11px] text-stone-500">Target</dt><dd className="tabular-nums">{c.target == null ? "—" : show(c, c.target)}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(["owner", "area_manager"]);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const o = await loadOverview(storeId);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Owner Command Center</h1>
      <p className="mb-3 text-sm text-stone-600">{storeId ? "This store" : "All branches"} · {o.day}. Today, yesterday, month to date and the target sit on one screen. The existing Today desk is unchanged.</p>
      <Notice error={error} saved={saved} />
      <div className="mb-4 flex flex-wrap gap-2">
        <form action={sendOwnerEodSnapshot}><SubmitButton className="btn" pendingText="Sending…">Send Owner EOD Snapshot</SubmitButton></form>
        <Link className="btn-ghost" href="/app/desk">Open Today desk</Link>
      </div>
      <Cards title="Sales and margin" cards={o.sales} />
      <Cards title="Marketing and calls" cards={o.marketing} />
      <section className="mb-5">
        <h2 className="mb-2 font-semibold">Leads by channel</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr><th className="th">Channel</th><th className="th">Today</th><th className="th">Yesterday</th><th className="th">MTD</th></tr></thead>
            <tbody>
              {o.leadsByChannel.map((r) => (
                <tr key={r.channel} className="border-t border-stone-100">
                  <td className="td">{channelLabel(r.channel)}</td>
                  <td className="td tabular-nums">{r.today}</td>
                  <td className="td tabular-nums">{r.yesterday}</td>
                  <td className="td tabular-nums">{r.mtd}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="mb-5">
        <h2 className="mb-2 font-semibold">Treasury and gold exposure</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-sm">
          <li className="card p-3"><p className="text-xs text-stone-500">Cash</p><p className="font-semibold">{inr(o.treasury.cash)}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Bank</p><p className="font-semibold">{inr(o.treasury.bank)}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Vault fine gold</p><p className="font-semibold">{o.treasury.vaultG.toFixed(3)} g</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Transit</p><p className="font-semibold">{o.treasury.transitG.toFixed(3)} g</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">At refinery</p><p className="font-semibold">{o.treasury.refineryG.toFixed(3)} g</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Unhedged</p><p className="font-semibold">{o.treasury.unhedgedG.toFixed(3)} g</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Overdue refiner receivables</p><p className="font-semibold">{inr(o.treasury.overdueReceivable)}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Unpaid vendor bills</p><p className="font-semibold">{inr(o.treasury.unpaidBills)}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Overdue vendor bills</p><p className="font-semibold">{inr(o.treasury.overdueBills)}</p></li>
        </ul>
      </section>
      <section className="mb-5">
        <h2 className="mb-2 font-semibold">Operations and HR</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-sm">
          <li className="card p-3"><p className="text-xs text-stone-500">Checked in / active</p><p className="font-semibold">{o.hr.checkedIn} / {o.hr.activeStaff}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Pending leave</p><p className="font-semibold">{o.hr.pendingLeave}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Open handovers</p><p className="font-semibold">{o.hr.openHandovers}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Melt-variance outliers</p><p className="font-semibold">{o.hr.meltOutliers}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Police certs due in 30 days</p><p className="font-semibold">{o.hr.expiringPolice}</p></li>
        </ul>
      </section>
      <section className="mb-5">
        <h2 className="mb-2 font-semibold">Compliance and risk</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 text-sm">
          <li className="card p-3"><p className="text-xs text-stone-500">Red-flagged tickets</p><p className="font-semibold">{o.compliance.redFlags}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Expiring scale certificates</p><p className="font-semibold">{o.compliance.expiringScales}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Stale rates (&gt;24h)</p><p className="font-semibold">{o.compliance.staleRates}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Negative cash / bank</p><p className="font-semibold">{o.compliance.negativeBalances}</p></li>
          <li className="card p-3"><p className="text-xs text-stone-500">Open police enquiries</p><p className="font-semibold">{o.compliance.openPolice}</p></li>
        </ul>
      </section>
      {user.role === "owner" && (
        <form action={saveFounderTarget} className="card mb-5 grid gap-2 sm:grid-cols-3">
          <label className="text-xs">Target metric
            <select className="input" name="metric">
              <option value="fine_g">Fine grams</option>
              <option value="payout">Payout</option>
              <option value="margin">Net margin</option>
              <option value="leads">Leads</option>
              <option value="conversion">Conversion %</option>
            </select>
          </label>
          <label className="text-xs">Month target<input className="input" name="value" inputMode="decimal" required /></label>
          <div className="flex items-end"><SubmitButton className="btn-ghost" pendingText="Saving…">Save target</SubmitButton></div>
        </form>
      )}
      <section>
        <h2 className="mb-2 font-semibold">Departments</h2>
        <ul className="flex flex-wrap gap-2 text-sm">
          {OVERVIEW_LINKS.map((l) => <li key={l.href}><Link className="btn-ghost" href={l.href}>{l.label}</Link></li>)}
        </ul>
      </section>
    </>
  );
}
