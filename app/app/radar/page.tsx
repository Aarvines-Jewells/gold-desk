import { requireUser } from "@/lib/auth";
import { radarRows } from "@/lib/radar";
import { inr } from "@/lib/format";
import { syncBooks } from "@/lib/postings";

export default async function RadarPage() {
  await requireUser(["owner", "area_manager", "treasury", "accountant"]);
  await syncBooks();
  const rows = await radarRows();
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Branch radar</h1>
      <p className="mb-4 text-sm text-stone-600">Side-by-side cash, gold, receivables, margin per gram and month P&amp;L. Scroll sideways on a phone.</p>
      <div className="overflow-x-auto">
        <table className="min-w-[720px] w-full text-sm">
          <thead><tr>
            {["Branch", "Cash", "Bank", "Vault g", "Transit g", "Refinery g", "Overdue", "Margin/g day", "Margin/g month", "Velocity", "Month P&L"].map((h) => <th key={h} className="th">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-stone-100">
                <td className="td font-semibold">{r.code}</td>
                <td className="td num">{inr(Math.round(r.cash))}</td>
                <td className="td num">{inr(Math.round(r.bank))}</td>
                <td className="td num">{r.vault_g.toFixed(1)}</td>
                <td className="td num">{r.transit_g.toFixed(1)}</td>
                <td className="td num">{r.refinery_g.toFixed(1)}</td>
                <td className="td num">{inr(Math.round(r.overdue))}</td>
                <td className="td num">{inr(Math.round(r.margin_g_day))}</td>
                <td className="td num">{inr(Math.round(r.margin_g_month))}</td>
                <td className="td num">{r.velocity.toFixed(2)}</td>
                <td className="td num">{inr(Math.round(r.pnl))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
