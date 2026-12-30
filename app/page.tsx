import Link from "next/link";
import { publicEnquiry } from "@/app/os";
import { RateBoard } from "@/components/RateBoard";
import { getBoard } from "@/lib/board";
import { getBrand } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const [board, brand] = await Promise.all([getBoard(), getBrand()]);
  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <header className="mb-6 mt-2 rounded-2xl border border-stone-200/80 bg-white p-5 shadow-sm sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">Published payout rates</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-stone-900">{brand.brandName}</h1>
        <p className="text-sm text-stone-600">{brand.legalName}{brand.phone ? ` · ${brand.phone}` : ""}</p>
        <p className="mt-3 max-w-2xl text-lg text-stone-700">Sell your gold at a published price. Our payout for every purity is on this page, and it is the rate on your slip.</p>
      </header>
      {board ? <RateBoard initial={board} /> : <p className="card">Today&rsquo;s payout rates have not been published yet. Please check back shortly.</p>}
      <section className="card mt-6">
        <h2 className="mb-1 font-semibold">Ask us to call</h2>
        <p className="mb-3 text-sm text-stone-600">We use this to call you about selling gold. Offers are sent only if you tick the box.</p>
        {sp.saved && <p className="mb-2 text-sm text-green-800">Received. We will call you.</p>}
        {sp.error && <p className="mb-2 text-sm text-red-800">{sp.error}</p>}
        <form action={publicEnquiry} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="utm_source" value={sp.utm_source ?? ""} />
          <input type="hidden" name="utm_medium" value={sp.utm_medium ?? ""} />
          <input type="hidden" name="utm_campaign" value={sp.utm_campaign ?? ""} />
          <input type="hidden" name="utm_term" value={sp.utm_term ?? ""} />
          <input type="hidden" name="utm_content" value={sp.utm_content ?? ""} />
          <input type="hidden" name="gclid" value={sp.gclid ?? ""} />
          <input type="hidden" name="fbclid" value={sp.fbclid ?? ""} />
          <input type="hidden" name="wbraid" value={sp.wbraid ?? ""} />
          <input type="hidden" name="gbraid" value={sp.gbraid ?? ""} />
          <label className="text-sm">Name<input className="input" name="name" required /></label>
          <label className="text-sm">Mobile<input className="input" name="phone" required inputMode="tel" /></label>
          <label className="text-sm">PIN code<input className="input" name="pincode" inputMode="numeric" maxLength={6} /></label>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="marketing_consent" className="mt-1 size-4" />
            <span>You may also message me about rates and offers later. You can still ask for this call without ticking.</span>
          </label>
          <button className="btn sm:col-span-2">Request a call</button>
        </form>
      </section>
      <footer className="mt-8 text-sm text-stone-500"><Link className="underline" href="/login">Staff sign in</Link></footer>
    </main>
  );
}
