import { uploadStaffDocument } from "@/app/hr";
import { Notice } from "@/components/Notice";
import { StaffTabs } from "@/components/StaffTabs";
import { SubmitButton } from "@/components/SubmitButton";
import { SENIOR, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";
import { STAFF_DOC_KINDS, STAFF_DOC_LABEL, expiryAlert, type StaffDocKind } from "@/lib/vault-rules";

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { error, saved } = await searchParams;
  const storeId = await viewStoreId(user);
  const senior = SENIOR.includes(user.role) || user.role === "accountant" || user.role === "hr";
  const day = todayIST();
  const people = senior ? await query<{ id: number; name: string }>(
    "select id, name from users where active and ($1::int is null or store_id = $1) order by name", [storeId],
  ) : [{ id: user.id, name: user.name }];
  const docs = await query<{
    id: number; name: string; kind: StaffDocKind; title: string; expires_on: string | null; file_id: number | null; created_at: Date;
  }>(
    `select d.id, u.name, d.kind, d.title, d.expires_on::text, d.file_id, d.created_at
       from staff_documents d join users u on u.id = d.user_id
      where ($1::int is null or d.store_id = $1) and ($2::boolean or d.user_id = $3)
      order by d.id desc`,
    [storeId, senior, user.id],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Employee vault</h1>
      <StaffTabs current="/app/staff/documents" />
      <p className="mb-3 text-sm text-stone-600">KYC, police verification, offer letters and SOP sign-offs. Police certificates due within 30 days also show on the Owner Command Center.</p>
      <Notice error={error} saved={saved} />
      <form action={uploadStaffDocument} className="card mb-4 grid gap-2 sm:grid-cols-2">
        {senior && (
          <label className="text-xs">Staff
            <select className="input" name="user_id">{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </label>
        )}
        <label className="text-xs">Type
          <select className="input" name="kind">{STAFF_DOC_KINDS.map((k) => <option key={k} value={k}>{STAFF_DOC_LABEL[k]}</option>)}</select>
        </label>
        <label className="text-xs">Title<input className="input" name="title" /></label>
        <label className="text-xs">Issued<input className="input" type="date" name="issued_on" /></label>
        <label className="text-xs">Expires<input className="input" type="date" name="expires_on" /></label>
        <label className="text-xs">Note<input className="input" name="note" /></label>
        <label className="text-xs sm:col-span-2">File<input className="input" type="file" name="file" required /></label>
        <div className="sm:col-span-2"><SubmitButton className="btn" pendingText="Uploading…">Save document</SubmitButton></div>
      </form>
      <ul className="space-y-2 text-sm">
        {docs.map((d) => {
          const alert = expiryAlert(d.expires_on, day);
          return (
            <li key={d.id} className="card">
              <p className="font-semibold">{d.name} · {STAFF_DOC_LABEL[d.kind]} · {d.title}</p>
              <p className="text-stone-600">{d.expires_on ? `Expires ${d.expires_on}` : "No expiry"}{alert === "soon" ? " · renew within 30 days" : ""}{alert === "expired" ? " · expired" : ""}</p>
              {d.file_id && <a className="text-amber-800 underline" href={`/app/files/${d.file_id}`}>Open file</a>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
