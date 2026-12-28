import { beginTotp, confirmTotp, revokeSession } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { otpauthUrl } from "@/lib/totp";
import { when } from "@/lib/format";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; enroll?: string }> }) {
  const user = await requireUser();
  const { error, saved, enroll } = await searchParams;
  const [row] = await query<{ totp_secret: string | null; totp_enabled: boolean }>("select totp_secret, totp_enabled from users where id = $1", [user.id]);
  const sessions = await query<{ id: number; ip: string; user_agent: string; created_at: Date; last_seen: Date; revoked_at: Date | null; name: string }>(
    `select s.id, s.ip, s.user_agent, s.created_at, s.last_seen, s.revoked_at, u.name
       from sessions s join users u on u.id = s.user_id
      where ($1 or s.user_id = $2) order by s.id desc limit 40`,
    [user.role === "owner", user.id],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Security</h1>
      <p className="mb-4 text-sm text-stone-600">Authenticator 2FA for senior roles, and the sessions that can be signed out from here.</p>
      <Notice error={error} saved={saved} />
      <section className="card mb-4">
        <h2 className="mb-2 font-semibold">Two-factor authentication</h2>
        <p className="mb-2 text-sm">{row?.totp_enabled ? "2FA is on for this account." : "2FA is off."}</p>
        {!row?.totp_enabled && <form action={beginTotp}><SubmitButton className="btn" pendingText="Working…">Start enrollment</SubmitButton></form>}
        {enroll && row?.totp_secret && (
          <div className="mt-3 text-sm">
            <p>Add this key in your authenticator: <code className="break-all">{row.totp_secret}</code></p>
            <p className="break-all text-xs text-stone-500">{otpauthUrl(row.totp_secret, user.email)}</p>
            <form action={confirmTotp} className="mt-2 flex gap-2">
              <input className="input" name="code" inputMode="numeric" placeholder="6-digit code" required />
              <SubmitButton className="btn" pendingText="Checking…">Confirm</SubmitButton>
            </form>
          </div>
        )}
      </section>
      <h2 className="mb-2 font-semibold">Active sessions</h2>
      <ul className="space-y-2 text-sm">
        {sessions.map((s) => (
          <li key={s.id} className="card flex flex-wrap items-center justify-between gap-2">
            <span>{s.name} · {s.ip || "unknown IP"} · last seen {when(s.last_seen)}{s.revoked_at ? " · revoked" : ""}<span className="block text-xs text-stone-500">{s.user_agent}</span></span>
            {!s.revoked_at && <form action={revokeSession}><input type="hidden" name="id" value={s.id} /><button className="btn-ghost">Revoke</button></form>}
          </li>
        ))}
      </ul>
    </>
  );
}
