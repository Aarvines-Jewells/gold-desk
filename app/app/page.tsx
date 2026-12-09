import Link from "next/link";
import { Notice } from "@/components/Notice";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";
import { latestSnapshot, listTickets } from "@/lib/data";
import { inr, when } from "@/lib/format";

const badge: Record<string, string> = {
  draft: "bg-amber-100 text-amber-900",
  signed: "bg-green-100 text-green-900",
  declined: "bg-stone-200 text-stone-700",
};

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const [{ error }, tickets, snap] = await Promise.all([searchParams, listTickets(user), latestSnapshot()]);
  return (
    <>
      <Notice error={error} />
      {!snap && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          No payout rates are published yet, so quotes cannot be made.
          {user.role === "owner" ? <> <Link className="font-semibold underline" href="/app/rates">Publish rates</Link>.</> : " Ask the owner to publish them."}
        </p>
      )}
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">Tickets</h1>
        {CAN_WRITE_TICKETS.includes(user.role) && <Link href="/app/tickets/new" className="btn">New ticket</Link>}
      </div>
      <div className="card overflow-x-auto p-0 sm:p-0">
        <table className="w-full text-sm">
          <thead className="border-b border-stone-200">
            <tr>
              <th className="th">Ticket</th><th className="th">Customer</th><th className="th">Status</th>
              <th className="th num">Payout</th><th className="th">Created</th><th className="th">By</th>
            </tr>
          </thead>
          <tbody>
            {tickets.length === 0 && <tr><td className="td text-stone-500" colSpan={6}>No tickets yet.</td></tr>}
            {tickets.map((t) => (
              <tr key={t.id} className="border-b border-stone-100 last:border-0">
                <td className="td"><Link className="font-semibold text-amber-800 underline" href={`/app/tickets/${t.id}`}>{t.number}</Link></td>
                <td className="td">{t.customer_name}<br /><span className="text-stone-500">{t.phone}</span></td>
                <td className="td"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge[t.status]}`}>{t.status}</span></td>
                <td className="td num">{t.total === null ? "" : inr(t.total)}</td>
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
