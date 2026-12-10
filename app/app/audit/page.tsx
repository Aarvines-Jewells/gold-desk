import { requireUser } from "@/lib/auth";
import { listAudit } from "@/lib/data";
import { when } from "@/lib/format";

export default async function AuditPage() {
  await requireUser(["owner"]);
  const rows = await listAudit();
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Audit log</h1>
      <p className="mb-4 text-sm text-stone-600">
        Settings and staff changes, hold-list matches, and every view of an ID photo or the purchase register. Entries cannot be edited or deleted. Each ticket keeps its own history on its page.
      </p>
      {rows.length === 0 ? <p className="card text-sm text-stone-500">Nothing recorded yet.</p> : (
        <ol className="card space-y-2 text-sm">
          {rows.map((a) => (
            <li key={a.id} className="border-b border-stone-100 pb-2 last:border-0 last:pb-0">
              <span className="text-stone-500">{when(a.created_at)} · {a.user_name ?? "System"}:</span> <span className="font-medium">{a.action}</span>
              {a.detail && <span className="block break-words text-stone-700">{a.detail}</span>}
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 text-xs text-stone-500">Showing the latest {rows.length} entries.</p>
    </>
  );
}
