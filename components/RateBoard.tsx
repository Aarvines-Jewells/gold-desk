"use client";

import { useEffect, useState } from "react";
import type { Board } from "@/lib/board";

/** The estimator is for household quantities. Larger lots are quoted in person. */
const MAX_ESTIMATE_GRAMS = 1000;

const rs = (n: number, d = 2) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });

export function RateBoard({ initial }: { initial: NonNullable<Board> }) {
  const [board, setBoard] = useState(initial);
  const [karat, setKarat] = useState(initial.rows.find((r) => r.karat === 22)?.karat ?? initial.rows[0]?.karat);
  const [weight, setWeight] = useState("10");
  /** A bracket the visitor tapped. Null: follow the bracket of the estimate. */
  const [picked, setPicked] = useState<number | null>(null);

  // Poll so a rate change by the owner reaches every open screen within seconds.
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        const next = await (await fetch("/api/rates", { cache: "no-store" })).json();
        if (next && Array.isArray(next.rows) && next.rows.length) setBoard(next);
      } catch {
        /* keep showing the last known rates */
      }
    }, 15000);
    return () => clearInterval(t);
  }, []);

  const rowAt = Math.max(0, board.rows.findIndex((r) => r.karat === karat));
  const row = board.rows[rowAt];
  const w = Number(weight);
  const tooHeavy = w > MAX_ESTIMATE_GRAMS;
  // With brackets, the pure gold in the estimate decides which one applies.
  const slabs = board.slabs;
  const fine = row && w > 0 ? Math.round(w * row.fineness * 10) / 1000 : 0;
  const auto = slabs ? slabs.reduce((at, s, i) => (fine + 1e-9 >= s.from ? i : at), 0) : -1;
  const shown = slabs ? Math.min(picked ?? auto, slabs.length - 1) : -1;
  const perGram = (i: number) => (slabs ? slabs[shown].perGram[i] : board.rows[i].perGram);
  const estimate = row && w > 0 ? Math.round(w * (slabs ? slabs[auto].perGram[rowAt] : row.perGram)) : 0;
  const next = slabs && auto < slabs.length - 1 ? slabs[auto + 1] : null;

  return (
    <div className="grid gap-4 md:grid-cols-5">
      <section className="card md:col-span-3">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">What we pay today, per gram</h2>
          <p className="text-sm text-stone-600">24K market rate {rs(board.marketRate)}/g</p>
        </div>
        {slabs && (
          <fieldset className="mb-4">
            <legend className="mb-2 text-sm text-stone-600">The more pure gold you bring in one visit, the more we pay per gram. Choose a bracket to see its rates.</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {slabs.map((s, i) => (
                <button
                  key={s.from} type="button" aria-pressed={i === shown} onClick={() => setPicked(i)}
                  className={`rounded-lg border px-3 py-2 text-left text-sm ${i === shown ? "border-amber-700 bg-amber-50 font-semibold" : "border-stone-300 bg-white"}`}
                >
                  <span className="block">{s.label}</span>
                  <span className="block text-amber-800">{s.pay}% of gold value</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-stone-500">Brackets count the pure gold in everything you sell in one visit: weight times purity.</p>
          </fieldset>
        )}
        <table className="w-full">
          <thead className="border-b border-stone-200">
            <tr><th className="th">Purity</th><th className="th num">Gold content</th><th className="th num">We pay per gram{slabs ? `, ${slabs[shown].label.toLowerCase()}` : ""}</th></tr>
          </thead>
          <tbody>
            {board.rows.map((r, i) => (
              <tr key={r.karat} className="border-b border-stone-100 last:border-0">
                <td className="td text-lg font-semibold">{r.karat}K</td>
                <td className="td num text-stone-600">{r.fineness}%</td>
                <td className="td num text-lg font-bold text-amber-800">{rs(perGram(i))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-stone-500" aria-live="polite">Rates last changed {board.updatedLabel}. This page refreshes itself.</p>
      </section>

      <section className="card h-fit md:col-span-2">
        <h2 className="mb-3 text-lg font-bold">Estimate your payout</h2>
        <div className="space-y-3">
          <div>
            <label className="label" htmlFor="calc-karat">Purity</label>
            <select className="input" id="calc-karat" value={karat} onChange={(e) => { setKarat(Number(e.target.value)); setPicked(null); }}>
              {board.rows.map((r) => <option key={r.karat} value={r.karat}>{r.karat}K ({r.fineness}%)</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="calc-weight">Weight in grams (without stones)</label>
            <input className="input" id="calc-weight" type="number" min="0" max={MAX_ESTIMATE_GRAMS} step="0.01" inputMode="decimal" value={weight} onChange={(e) => { setWeight(e.target.value); setPicked(null); }} />
          </div>
          {tooHeavy ? (
            <p className="rounded-lg bg-amber-50 p-3 text-center text-sm" role="status">
              This estimator covers up to {MAX_ESTIMATE_GRAMS.toLocaleString("en-IN")} g. For a larger quantity, please contact us for a quote.
            </p>
          ) : (
            <p className="rounded-lg bg-amber-50 p-3 text-center" aria-live="polite">
              <span className="block text-sm text-stone-600">Estimated payout</span>
              <span className="text-2xl font-bold text-amber-800">{rs(estimate, 0)}</span>
              {slabs && fine > 0 && (
                <span className="mt-1 block text-sm text-stone-600">
                  {fine.toFixed(2)} g of pure gold: {slabs[auto].label.toLowerCase()}, we pay {slabs[auto].pay}%.
                  {next && <> Bring {(next.from - fine).toFixed(2)} g more pure gold for {next.pay}%.</>}
                </span>
              )}
            </p>
          )}
          <p className="text-xs text-stone-500">An estimate. The final amount depends on the weight and purity we measure in front of you.</p>
        </div>
      </section>
    </div>
  );
}
