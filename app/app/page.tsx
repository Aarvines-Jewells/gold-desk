import Link from "next/link";
import { Notice } from "@/components/Notice";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";
import { getBrand, latestSnapshot, listDevices, listTickets, type Ticket } from "@/lib/data";
import { viewStoreId } from "@/lib/scope";
import { inr, when } from "@/lib/format";

const badge: Record<Ticket["status"], string> = {
  draft: "bg-amber-100 text-amber-900",
  melting: "bg-blue-100 text-blue-900",
  signed: "bg-green-100 text-green-900",
  declined: "bg-stone-200 text-stone-700",
  void: "bg-stone-200 text-stone-500 line-through",
};

/** The amount worth showing in the list: the final payout, or the estimate while the melt is pending. */
const amount = (t: Ticket) =>
  t.total !== null ? inr(t.total) : t.status === "melting" && t.estimate_total !== null ? `${inr(t.estimate_total)} est.` : "";

/** A signed ticket is only finished once the money has gone out. */
const Status = ({ t }: { t: Ticket }) => {
  const due = t.status === "signed" && t.paid < (t.total ?? 0);
  return (
    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${due ? "bg-amber-100 text-amber-900" : badge[t.status]}`}>
      {t.status === "signed" ? (due ? "payment due" : "paid") : t.status}
    </span>
  );
};

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ error?: string; q?: string }> }) {
  const user = await requireUser();
  const { error, q = "" } = await searchParams;
  const view = await viewStoreId(user);
  const [tickets, snap, brand, devices] = await Promise.all([listTickets(user, q), latestSnapshot(view), getBrand(), listDevices(view)]);
  const scales = devices.filter((d) => d.kind === "scale" && d.active);
  const none = q ? `No tickets match "${q}".` : "No tickets yet.";
  return (
    <>
      <Notice error={error} />
      {!snap && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No payout rates are published yet, so quotes cannot be made.
          {user.role === "owner" ? <> <Link className="font-semibold underline" href="/app/rates">Publish rates</Link>.</> : " Ask the owner to publish them."}
        </p>
      )}
      {user.role === "owner" && (!brand.address || !brand.phone) && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The business address or phone is blank. Purchase vouchers cannot be issued until they are filled in.{" "}
          <Link className="font-semibold underline" href="/app/settings">Add them in Settings</Link>.
        </p>
      )}
      {user.role === "owner" && scales.length === 0 && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No verified scale is registered, so tickets do not record which scale was used.{" "}
          <Link className="font-semibold underline" href="/app/settings#devices">Add your scale in Settings</Link>.
        </p>
      )}
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">Tickets</h1>
        {CAN_WRITE_TICKETS.includes(user.role) && <Link href="/app/tickets/new" className="btn">New ticket</Link>}
      </div>
      <form className="mb-4 flex gap-2" role="search">
        <label className="sr-only" htmlFor="q">Search tickets</label>
        <input className="input" id="q" name="q" type="search" defaultValue={q} placeholder="Number, name or phone" enterKeyHint="search" />
        <button className="btn-ghost">Search</button>
        {q && <Link href="/app" className="btn-ghost">Clear</Link>}
      </form>

      {/* Phones: one card per ticket, so the payout is always on screen. */}
      <ul className="space-y-2 sm:hidden">
        {tickets.length === 0 && <li className="card text-sm text-stone-500">{none}</li>}
        {tickets.map((t) => (
          <li key={t.id}>
            <Link href={`/app/tickets/${t.id}`} className="card block">
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold text-amber-800 underline">{t.number}</span>
                <Status t={t} />
              </span>
              <span className="mt-1 flex items-baseline justify-between gap-2">
                <span>{t.customer_name}</span>
                <span className="font-semibold tabular-nums">{amount(t)}</span>
              </span>
              <span className="mt-1 block text-xs text-stone-500">{t.phone} · {when(t.created_at)} · {t.created_by_name}</span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="card hidden overflow-x-auto p-0 sm:block sm:p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-stone-200">
            <tr>
              <th className="th">Ticket</th><th className="th">Customer</th><th className="th">Status</th>
              <th className="th num">Payout</th><th className="th">Created</th><th className="th">By</th>
            </tr>
          </thead>
          <tbody>
            {tickets.length === 0 && <tr><td className="td text-stone-500" colSpan={6}>{none}</td></tr>}
            {tickets.map((t) => (
              <tr key={t.id} className="border-b border-stone-100 last:border-0">
                <td className="td"><Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${t.id}`}>{t.number}</Link></td>
                <td className="td">{t.customer_name}<br /><span className="text-stone-500">{t.phone}</span></td>
                <td className="td"><Status t={t} /></td>
                <td className="td num">{amount(t)}</td>
                <td className="td whitespace-nowrap">{when(t.created_at)}</td>
                <td className="td">{t.created_by_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
