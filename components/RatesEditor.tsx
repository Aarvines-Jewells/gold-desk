"use client";

import { useActionState, useState } from "react";
import { publishRates } from "@/app/actions";
import {
  bandKeepPercent, bandPayoutPerGram, finenessForKarat, validateConfig,
  type Band, type BandMode, type GlobalMode, type RateConfig,
} from "@/lib/pricing";

const rs = (n: number) => "Rs " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

const MODE_LABEL: Record<BandMode, string> = {
  inherit: "Follow the rule for all",
  percent: "Pay % of gold value",
  tunch: "Deduct purity points",
  fixed: "Fixed Rs per gram",
};

type Draft = { marketRate: string; gMode: GlobalMode; gValue: string; bands: (Omit<Band, "value" | "fineness" | "karat"> & { karat: string; fineness: string; value: string })[] };

const toDraft = (c: RateConfig): Draft => ({
  marketRate: c.marketRate ? String(c.marketRate) : "",
  gMode: c.global.mode,
  gValue: String(c.global.value),
  bands: c.bands.map((b) => ({ karat: String(b.karat), fineness: String(b.fineness), mode: b.mode, value: b.value === null ? "" : String(b.value), visible: b.visible })),
});

const toConfig = (d: Draft): RateConfig => ({
  marketRate: num(d.marketRate),
  global: { mode: d.gMode, value: num(d.gValue) },
  bands: d.bands.map((b) => ({
    karat: num(b.karat), fineness: num(b.fineness), mode: b.mode,
    value: b.mode === "inherit" ? null : num(b.value), visible: b.visible,
  })),
});

export function RatesEditor({ initial }: { initial: RateConfig }) {
  const [d, setD] = useState<Draft>(() => toDraft(initial));
  const [serverError, action, pending] = useActionState(publishRates, null);
  const [bulk, setBulk] = useState("");
  const cfg = toConfig(d);
  const complete =
    [cfg.marketRate, cfg.global.value].every(Number.isFinite) &&
    cfg.bands.every((b) => Number.isFinite(b.karat) && Number.isFinite(b.fineness) && (b.mode === "inherit" || Number.isFinite(b.value)));
  const problem = complete ? validateConfig(cfg) : "Fill in every number before publishing.";
  const previewOk = Number.isFinite(cfg.marketRate) && cfg.marketRate > 0 && Number.isFinite(cfg.global.value);
  const setBand = (i: number, patch: Partial<Draft["bands"][number]>) =>
    setD({ ...d, bands: d.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  // Shift every per-purity override by the same amount, in its own unit.
  const shiftOverrides = () => {
    const delta = num(bulk);
    if (!Number.isFinite(delta)) return;
    setD({
      ...d,
      gValue: String(Math.round((num(d.gValue) + delta) * 100) / 100),
      bands: d.bands.map((b) =>
        b.mode === "percent" || b.mode === "tunch" ? { ...b, value: String(Math.round((num(b.value) + delta) * 100) / 100) } : b,
      ),
    });
    setBulk("");
  };

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="config" value={JSON.stringify(cfg)} />

      <section className="card grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="marketRate">24K market rate (Rs per gram)</label>
          <input className="input" id="marketRate" type="number" step="0.01" min="0" inputMode="decimal" value={d.marketRate} onChange={(e) => setD({ ...d, marketRate: e.target.value })} />
          <p className="mt-1 text-xs text-stone-500">Every payout below moves with this number.</p>
        </div>
        <div>
          <label className="label" htmlFor="gMode">Rule for all purities</label>
          <select className="input" id="gMode" value={d.gMode} onChange={(e) => setD({ ...d, gMode: e.target.value as GlobalMode })}>
            <option value="percent">Pay % of gold value</option>
            <option value="tunch">Deduct purity points (tunch)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="gValue">{d.gMode === "percent" ? "Percent paid" : "Points deducted"}</label>
          <input className="input" id="gValue" type="number" step="0.01" min="0" inputMode="decimal" value={d.gValue} onChange={(e) => setD({ ...d, gValue: e.target.value })} />
          <p className="mt-1 text-xs text-stone-500">Applies to every purity set to &ldquo;Follow the rule for all&rdquo;.</p>
        </div>
      </section>

      <section className="card">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-semibold">Payout by purity</h2>
          <div className="flex items-end gap-2">
            <div>
              <label className="label" htmlFor="bulk">Shift all % and point rules by</label>
              <input className="input w-36" id="bulk" type="number" step="0.01" inputMode="decimal" placeholder="e.g. 0.5 or -0.5" value={bulk} onChange={(e) => setBulk(e.target.value)} />
            </div>
            <button type="button" className="btn-ghost" onClick={shiftOverrides}>Apply</button>
            <button type="button" className="btn-ghost" onClick={() => setD({ ...d, bands: d.bands.map((b) => ({ ...b, mode: "inherit", value: "" })) })}>
              Reset all to the rule for all
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-stone-200">
              <tr>
                <th className="th">Karat</th><th className="th">Gold %</th><th className="th">Rule</th><th className="th">Value</th>
                <th className="th num">We pay / g</th><th className="th num">You keep</th><th className="th">On board</th><th className="th" />
              </tr>
            </thead>
            <tbody>
              {d.bands.map((b, i) => {
                const band = cfg.bands[i];
                const ok = previewOk && Number.isFinite(band.fineness) && (band.mode === "inherit" || Number.isFinite(band.value));
                return (
                  <tr key={i} className="border-b border-stone-100">
                    <td className="td"><input aria-label="Karat" className="input w-20" type="number" step="0.5" min="1" max="24" value={b.karat} onChange={(e) => {
                      // Fill the gold content from the karat unless the owner has typed their own figure.
                      const auto = b.fineness === "" || num(b.fineness) === finenessForKarat(num(b.karat));
                      const k = num(e.target.value);
                      setBand(i, { karat: e.target.value, ...(auto && k > 0 && k <= 24 ? { fineness: String(finenessForKarat(k)) } : {}) });
                    }} /></td>
                    <td className="td"><input aria-label={`${b.karat}K gold percent`} className="input w-24" type="number" step="0.01" min="0" max="100" value={b.fineness} onChange={(e) => setBand(i, { fineness: e.target.value })} /></td>
                    <td className="td">
                      <select aria-label={`${b.karat}K rule`} className="input min-w-48" value={b.mode} onChange={(e) => setBand(i, { mode: e.target.value as BandMode, value: "" })}>
                        {(Object.keys(MODE_LABEL) as BandMode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                      </select>
                    </td>
                    <td className="td">
                      {b.mode !== "inherit" && (
                        <input aria-label={`${b.karat}K value`} className="input w-28" type="number" step="0.01" min="0" inputMode="decimal" value={b.value} onChange={(e) => setBand(i, { value: e.target.value })} />
                      )}
                    </td>
                    <td className="td num font-semibold">{ok ? rs(bandPayoutPerGram(cfg, band)) : ""}</td>
                    <td className="td num text-stone-600">{ok ? bandKeepPercent(cfg, band).toFixed(2) + "%" : ""}</td>
                    <td className="td"><input aria-label={`Show ${b.karat}K on the public board`} type="checkbox" className="size-4" checked={b.visible} onChange={(e) => setBand(i, { visible: e.target.checked })} /></td>
                    <td className="td"><button type="button" className="text-sm text-red-700 underline" onClick={() => setD({ ...d, bands: d.bands.filter((_, j) => j !== i) })}>Remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn-ghost mt-3" onClick={() => setD({ ...d, bands: [...d.bands, { karat: "", fineness: "", mode: "inherit", value: "", visible: true }] })}>
          Add a purity
        </button>
      </section>

      {(problem || serverError) && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{serverError ?? problem}</p>}
      <button className="btn" disabled={pending || !!problem}>{pending ? "Publishing" : "Publish rates"}</button>
      <p className="text-xs text-stone-500">Publishing updates the public board and all open quotes at once. Signed tickets keep the rates they were signed on.</p>
    </form>
  );
}
