import { saveSpend } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { channelRoi } from "@/lib/insights";
import { viewStoreId } from "@/lib/scope";

export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(["owner"]);
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const spend = await query<{ channel: string; amount: number }>(
    "select channel, coalesce(sum(amount),0)::float8 as amount from marketing_spend where ($1::int is null or store_id = $1) group by channel",
    [storeId],
  );
  const leads = await query<{ source: string; leads: number; won: number; revenue: number }>(
    `select coalesce(nullif(l.source, ''), l.channel) as source, count(*)::int as leads,
            count(*) filter (where l.status = 'won')::int as won,
            coalesce(sum(t.total), 0)::float8 as revenue
       from leads l left join tickets t on t.id = l.ticket_id and t.status = 'signed'
      where ($1::int is null or l.store_id = $1)
      group by 1`,
    [storeId],
  );
  const spendOf = new Map(spend.map((s) => [s.channel, Number(s.amount)]));
  const roi = channelRoi(leads.map((l) => ({
    channel: l.source, leads: l.leads, won: l.won, revenue: Number(l.revenue), spend: spendOf.get(l.source) ?? 0,
  })));
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Marketing</h1>
      <p className="mb-4 text-sm text-stone-600">Cost per won enquiry and rupees of signed purchases per rupee spent. Enter what you spent on each channel. The channel name should match the source on the enquiry.</p>
      <Notice error={error} saved={saved} />
      <ul className="mb-4 space-y-2 text-sm">
        {roi.map((r) => (
          <li key={r.channel} className="card">
            <p className="font-semibold">{r.channel}</p>
            <p>{r.leads} enquiries · {r.won} won{r.conversion !== null ? ` (${r.conversion}%)` : ""} · revenue {inr(r.revenue)}</p>
            <p>Spend {inr(r.spend)} · cost per won enquiry {r.cpa === null ? "—" : inr(r.cpa)} · revenue per rupee {r.revenuePerRupee === null ? "—" : r.revenuePerRupee}</p>
          </li>
        ))}
        {roi.length === 0 && <li className="card text-stone-500">No enquiries yet.</li>}
      </ul>
      {storeId && (
        <form action={saveSpend} className="card grid grid-cols-2 gap-2">
          <label className="text-xs">Channel<input className="input" name="channel" required placeholder="google" /></label>
          <label className="text-xs">Month<input className="input" name="month" type="month" required /></label>
          <label className="text-xs">Amount spent<input className="input" name="amount" inputMode="decimal" required /></label>
          <label className="text-xs">Note<input className="input" name="note" /></label>
          <div className="col-span-2"><SubmitButton className="btn" pendingText="Saving…">Add spend</SubmitButton></div>
        </form>
      )}
    </>
  );
}
