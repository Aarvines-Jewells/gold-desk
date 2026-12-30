import { saveReferral } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";

export default async function ReferralsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  await requireUser(["owner", "manager", "area_manager", "marketing"]);
  const { error, saved } = await searchParams;
  const codes = await query<{ id: number; code: string; partner_name: string; commission_bps: number; accrued: number }>(
    `select c.id, c.code, c.partner_name, c.commission_bps, coalesce(sum(l.commission),0)::int as accrued
       from referral_codes c left join referral_ledger l on l.code_id = c.id and l.status = 'accrued'
      group by c.id order by c.id desc`,
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Referral partners</h1>
      <p className="mb-4 text-sm text-stone-600">Broker and jeweller codes. Commission is accrued when a referred ticket is signed.</p>
      <Notice error={error} saved={saved} />
      <form action={saveReferral} className="card mb-4 grid gap-2 sm:grid-cols-2">
        <input className="input uppercase" name="code" placeholder="Code" required />
        <input className="input" name="partner_name" placeholder="Partner name" required />
        <input className="input" name="phone" placeholder="Phone" />
        <input className="input" name="commission_bps" type="number" defaultValue={50} />
        <SubmitButton className="btn" pendingText="Saving…">Save code</SubmitButton>
      </form>
      <ul className="space-y-2 text-sm">{codes.map((c) => <li key={c.id} className="card">{c.code} · {c.partner_name} · {c.commission_bps} bps · accrued {inr(c.accrued)}</li>)}</ul>
    </>
  );
}
