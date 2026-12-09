import Link from "next/link";
import { RateBoard } from "@/components/RateBoard";
import { getBoard } from "@/lib/board";
import { getBrand } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [board, brand] = await Promise.all([getBoard(), getBrand()]);
  return (
    <main className="mx-auto max-w-5xl p-4">
      <header className="mb-6 mt-4">
        <h1 className="text-3xl font-bold text-amber-800">{brand.brandName}</h1>
        <p className="text-sm text-stone-600">{brand.legalName}{brand.phone ? ` · ${brand.phone}` : ""}</p>
        <p className="mt-3 max-w-2xl text-lg">Sell your gold at a published price. Our payout for every purity is on this page, and it is the rate on your slip.</p>
      </header>
      {board ? <RateBoard initial={board} /> : <p className="card">Today&rsquo;s payout rates have not been published yet. Please check back shortly.</p>}
      <footer className="mt-8 text-sm text-stone-500"><Link className="underline" href="/login">Staff sign in</Link></footer>
    </main>
  );
}
