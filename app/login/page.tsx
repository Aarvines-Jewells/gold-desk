import Link from "next/link";
import { redirect } from "next/navigation";
import { login } from "@/app/actions";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { currentUser, roleHome } from "@/lib/auth";
import { getBrand } from "@/lib/data";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const signedIn = await currentUser();
  if (signedIn) redirect(roleHome(signedIn.role));
  const { error } = await searchParams;
  const brand = await getBrand();
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-4">
      <div className="mb-6 text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-amber-800">{brand.brandName}</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Staff sign in</h1>
        <p className="mt-2 text-sm text-stone-600">Use the email the owner created for you. After sign-in you land on your department desk.</p>
      </div>
      <Notice error={error} />
      <form action={login} className="card space-y-4">
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="username" required />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input className="input" id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <SubmitButton className="btn w-full" pendingText="Signing in…">Sign in</SubmitButton>
      </form>
      <p className="mt-4 text-center text-sm text-stone-500"><Link className="underline" href="/">Back to today&rsquo;s rates</Link></p>
    </main>
  );
}
