import { getBrand, getItems, type Ticket } from "@/lib/data";
import { query } from "@/lib/db";
import { inr, when } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };

export default async function VerifyPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [ticket] = /^[A-Za-z0-9_-]{8,20}$/.test(code)
    ? await query<Ticket>("select * from tickets where verify_code = $1 and status = 'signed'", [code])
    : [];
  const brand = await getBrand();
  if (!ticket)
    return <main className="mx-auto max-w-md p-6"><h1 className="text-xl font-bold text-red-700">Slip not found</h1><p className="mt-2">This code does not match any slip issued by {brand.brandName}.</p></main>;
  // For melted gold the slip is for the melt result, not the counter estimate.
  const stage = ticket.estimate_at ? "melt" : "quote";
  const items = (await getItems(ticket.id)).filter((it) => it.stage === stage);
  return (
    <main className="mx-auto max-w-md p-6">
      <p className="text-sm font-semibold text-green-700">Genuine slip</p>
      <h1 className="text-2xl font-bold">{brand.brandName} · {ticket.number}</h1>
      <p className="text-sm text-stone-600">{brand.legalName} · signed {ticket.signed_at ? when(ticket.signed_at) : ""}</p>
      <ul className="card mt-4 space-y-2 text-sm">
        {items.map((it) => (
          <li key={it.id} className="flex justify-between gap-3">
            <span>{it.description}: {it.net_weight.toFixed(2)} g at {it.purity.toFixed(2)}%</span>
            <span className="font-semibold">{inr(it.payout ?? 0)}</span>
          </li>
        ))}
        <li className="flex justify-between border-t border-stone-200 pt-2 text-base font-bold"><span>Total payout</span><span>{inr(ticket.total ?? 0)}</span></li>
      </ul>
      <p className="mt-3 text-xs text-stone-500">Customer details are not shown on this page.</p>
    </main>
  );
}
