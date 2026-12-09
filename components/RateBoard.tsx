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

  // Poll so a rate change by the owner reaches every open screen within seconds.
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        const next = await (await fetch("/api/rates", { cache: "no-store" })).json();
        if (next) setBoard(next);
      } catch {
        /* keep showing the last known rates */
      }
    }, 15000);
    return () => clearInterval(t);
  }, []);

  const row = board.rows.find((r) => r.karat === karat) ?? board.rows[0];
  const w = Number(weight);
  const tooHeavy = w > MAX_ESTIMATE_GRAMS;

  return (
    <div className="grid gap-4 md:grid-cols-5">
      <section className="card md:col-span-3">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">What we pay today, per gram</h2>
          <p className="text-sm text-stone-600">24K market rate {rs(board.marketRate)}/g</p>
        </div>
        <table className="w-full">
          <thead className="border-b border-stone-200">
            <tr><th className="th">Purity</th><th className="th num">Gold content</th><th className="th num">We pay per gram</th></tr>
          </thead>
          <tbody>
            {board.rows.map((r) => (
              <tr key={r.karat} className="border-b border-stone-100 last:border-0">
                <td className="td text-lg font-semibold">{r.karat}K</td>
                <td className="td num text-stone-600">{r.fineness}%</td>
                <td className="td num text-lg font-bold text-amber-800">{rs(r.perGram)}</td>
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
            <select className="input" id="calc-karat" value={karat} onChange={(e) => setKarat(Number(e.target.value))}>
              {board.rows.map((r) => <option key={r.karat} value={r.karat}>{r.karat}K ({r.fineness}%)</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="calc-weight">Weight in grams (without stones)</label>
            <input className="input" id="calc-weight" type="number" min="0" max={MAX_ESTIMATE_GRAMS} step="0.01" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} />
          </div>
          {tooHeavy ? (
            <p className="rounded-lg bg-amber-50 p-3 text-center text-sm" role="status">
              This estimator covers up to {MAX_ESTIMATE_GRAMS.toLocaleString("en-IN")} g. For a larger quantity, please contact us for a quote.
            </p>
          ) : (
            <p className="rounded-lg bg-amber-50 p-3 text-center" aria-live="polite">
              <span className="block text-sm text-stone-600">Estimated payout</span>
              <span className="text-2xl font-bold text-amber-800">{row && w > 0 ? rs(Math.round(w * row.perGram), 0) : "₹0"}</span>
            </p>
          )}
          <p className="text-xs text-stone-500">An estimate. The final amount depends on the weight and purity we measure in front of you.</p>
        </div>
      </section>
    </div>
  );
}
