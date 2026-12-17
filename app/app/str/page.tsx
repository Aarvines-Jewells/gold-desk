import { saveStr } from "@/app/police";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";

/** Owner only. Counter staff are not given a link, and nothing here is printed for the seller. */
export default async function StrPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; tickets?: string }> }) {
  await requireUser(["owner"]);
  const sp = await searchParams;
  const cases = await query<{ id: number; subject: string; suspicion_on: string; due_on: string; status: string; kind: string }>(
    "select id, subject, suspicion_on::text, due_on::text, status, kind from str_cases order by id desc limit 30",
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Suspicious transaction drafts</h1>
      <p className="mb-4 text-sm text-stone-600">Only you can see this. Do not tell the seller that a draft exists. The due date is 7 days after you record that you formed a suspicion. Filing with FIU-IND, if you are a reporting entity, is for your CA to confirm.</p>
      <Notice error={sp.error} saved={sp.saved} />
      <ul className="mb-4 space-y-2 text-sm">
        {cases.map((c) => (
          <li key={c.id} className="card">{c.subject} · {c.kind} · suspicion {c.suspicion_on} · due {c.due_on} · {c.status} · <a className="text-amber-800 underline" href={`/app/str/export?id=${c.id}`}>Export</a></li>
        ))}
      </ul>
      <form action={saveStr} className="card grid gap-2">
        <label className="text-xs">Subject<input className="input" name="subject" required /></label>
        <label className="text-xs">Ticket numbers, if any<input className="input" name="tickets" defaultValue={sp.tickets ?? ""} placeholder="GD-00010 GD-00011" /></label>
        <label className="text-xs">Why it is suspicious<textarea className="input" name="grounds" rows={3} required /></label>
        <label className="text-xs">Flags<input className="input" name="flags" placeholder="repeat seller, cash just under the cap" /></label>
        <label className="text-xs">Amount (Rs)<input className="input" name="amount" inputMode="numeric" /></label>
        <label className="text-xs">Kind
          <select className="input" name="kind"><option value="executed">Completed</option><option value="attempted">Attempted</option></select>
        </label>
        <label className="text-xs">Date you formed the suspicion<input className="input" type="date" name="suspicion_on" defaultValue={todayIST()} required /></label>
        <SubmitButton className="btn" pendingText="Saving…">Save the draft</SubmitButton>
      </form>
    </>
  );
}
