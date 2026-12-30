import { dismissFollowup, refreshFollowups, saveFollowupRule, sendFollowup } from "@/app/followups";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { LEADS_DESK, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { refreshFollowupQueue } from "@/lib/followup-data";
import { FOLLOWUP_LABEL, type FollowupKind } from "@/lib/followup-rules";
import { viewStoreId } from "@/lib/scope";

export default async function FollowupsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser(LEADS_DESK);
  const { error, saved } = await searchParams;
  await refreshFollowupQueue(query);
  const storeId = await viewStoreId(user);
  const rules = await query<{ kind: FollowupKind; enabled: boolean; delay_hours: number; template: string }>(
    "select kind, enabled, delay_hours, template from followup_rules order by kind",
  );
  const rows = await query<{ id: number; kind: FollowupKind; phone: string; body: string; status: string; due_at: Date }>(
    `select id, kind, phone, body, status, due_at from followup_queue
      where ($1::int is null or store_id = $1) order by id desc limit 80`,
    [storeId],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Follow-up queue</h1>
      <p className="mb-3 text-sm text-stone-600">WhatsApp follow-ups for missed calls, unbooked quotes, visit no-shows and Google review requests. Sending uses the existing WhatsApp adapter, or logs a no-op when it is not configured.</p>
      <Notice error={error} saved={saved} />
      <form action={refreshFollowups} className="mb-4"><SubmitButton className="btn-ghost" pendingText="Refreshing…">Refresh queue</SubmitButton></form>
      {(user.role === "owner" || user.role === "area_manager") && rules.map((r) => (
        <form key={r.kind} action={saveFollowupRule} className="card mb-3 grid gap-2">
          <p className="font-semibold">{FOLLOWUP_LABEL[r.kind]}</p>
          <input type="hidden" name="kind" value={r.kind} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={r.enabled} /> Enabled</label>
          <label className="text-xs">Delay hours<input className="input" name="delay_hours" type="number" defaultValue={r.delay_hours} /></label>
          <label className="text-xs">Template<textarea className="input" name="template" defaultValue={r.template} rows={2} /></label>
          <SubmitButton className="btn-ghost" pendingText="Saving…">Save rule</SubmitButton>
        </form>
      ))}
      <ul className="space-y-2 text-sm">
        {rows.map((r) => (
          <li key={r.id} className="card">
            <p className="font-semibold">{FOLLOWUP_LABEL[r.kind]} · {r.phone} · {r.status}</p>
            <p>{r.body}</p>
            {r.status === "queued" && (
              <div className="mt-2 flex flex-wrap gap-2">
                <form action={sendFollowup}><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn" pendingText="Sending…">Send WhatsApp</SubmitButton></form>
                <form action={dismissFollowup}><input type="hidden" name="id" value={r.id} /><SubmitButton className="btn-ghost" pendingText="Saving…">Dismiss</SubmitButton></form>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
