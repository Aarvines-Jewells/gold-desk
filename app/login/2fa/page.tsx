import { redirect } from "next/navigation";
import { verifyLogin2fa } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { pending2faUser } from "@/lib/auth";

export default async function TwoFactorPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await pending2faUser())) redirect("/login");
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-4">
      <h1 className="mb-2 text-3xl font-bold tracking-tight">Authenticator code</h1>
      <p className="mb-4 text-sm text-stone-600">Enter the 6-digit code from your authenticator app.</p>
      <Notice error={error} />
      <form action={verifyLogin2fa} className="card space-y-4">
        <div>
          <label className="label" htmlFor="code">Code</label>
          <input className="input" id="code" name="code" inputMode="numeric" pattern="[0-9]{6}" required autoComplete="one-time-code" />
        </div>
        <SubmitButton className="btn w-full" pendingText="Checking…">Continue</SubmitButton>
      </form>
    </main>
  );
}
