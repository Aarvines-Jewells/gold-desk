"use client";

import { useActionState, useState } from "react";
import { publishRates } from "@/app/actions";
import {
  SUGGESTED_SLABS, bandKeepPercent, bandPayoutPerGram, configForSlab, finenessForKarat, slabLabel, validateConfig,
  type Band, type BandMode, type GlobalMode, type RateConfig,
} from "@/lib/pricing";

const rs = (n: number) => "Rs " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

/** Column widths of the purity table from the sm breakpoint up. */
const COLS = "sm:grid-cols-[5rem_6rem_minmax(11rem,1fr)_6rem_8rem_5rem_4.5rem_4rem]";

const MODE_LABEL: Record<BandMode, string> = {
  inherit: "Follow the rule for all",
  percent: "Pay % of gold value",
  tunch: "Deduct purity points",
  fixed: "Fixed Rs per gram",
};

type Draft = { marketRate: string; gMode: GlobalMode; gValue: string; slabsOn: boolean; slabs: { from: string; keep: string }[]; bands: (Omit<Band, "value" | "fineness" | "karat"> & { karat: string; fineness: string; value: string })[] };

const toDraft = (c: RateConfig): Draft => ({
  marketRate: c.marketRate ? String(c.marketRate) : "",
  gMode: c.global.mode,
  gValue: String(c.global.value),
  slabsOn: (c.slabs?.length ?? 0) > 0,
  slabs: (c.slabs ?? []).map((s) => ({ from: String(s.from), keep: String(s.keep) })),
  bands: c.bands.map((b) => ({ karat: String(b.karat), fineness: String(b.fineness), mode: b.mode, value: b.value === null ? "" : String(b.value), visible: b.visible })),
});

const toConfig = (d: Draft): RateConfig => ({
  marketRate: num(d.marketRate),
  global: { mode: d.gMode, value: num(d.gValue) },
  ...(d.slabsOn && d.slabs.length > 0 ? { slabs: d.slabs.map((s) => ({ from: num(s.from), keep: num(s.keep) })) } : {}),
  bands: d.bands.map((b) => ({
    karat: num(b.karat), fineness: num(b.fineness), mode: b.mode,
    value: b.mode === "inherit" ? null : num(b.value), visible: b.visible,
  })),
});

export function RatesEditor({ initial, stores = [], storeId = 0 }: { initial: RateConfig; stores?: { id: number; name: string }[]; storeId?: number }) {
  const [d, setD] = useState<Draft>(() => toDraft(initial));
  const [store, setStore] = useState(storeId);
  const [serverError, action, pending] = useActionState(publishRates, null);
  const [bulk, setBulk] = useState("");
  /** Which bracket the per-gram preview below shows. */
  const [preview, setPreview] = useState(0);
  const full = toConfig(d);
  const slabsOk = !full.slabs || full.slabs.every((s) => Number.isFinite(s.from) && Number.isFinite(s.keep));
  const previewAt = full.slabs ? Math.min(preview, full.slabs.length - 1) : -1;
  // The figures in the table are those of the bracket being previewed.
  const cfg = full.slabs && slabsOk ? configForSlab(full, previewAt) : full;
  const setSlab = (i: number, patch: Partial<Draft["slabs"][number]>) => setD({ ...d, slabs: d.slabs.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const complete = slabsOk &&
    [cfg.marketRate, cfg.global.value].every(Number.isFinite) &&
    cfg.bands.every((b) => Number.isFinite(b.karat) && Number.isFinite(b.fineness) && (b.mode === "inherit" || Number.isFinite(b.value)));
  const problem = complete ? validateConfig(full) : "Fill in every number before publishing.";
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
    <form action={action} className="space-y-4 pb-28 sm:pb-0">
      <input type="hidden" name="config" value={JSON.stringify(full)} />
      <input type="hidden" name="store_id" value={store || ""} />
      {stores.length > 0 && (
        <div className="card">
          <label className="label" htmlFor="rate_store">Store these rates belong to</label>
          <select className="input" id="rate_store" value={store} onChange={(e) => setStore(Number(e.target.value))}>
            {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}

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

      <section className="card" id="brackets">
        <label className="flex items-start gap-2">
          <input
            type="checkbox" className="mt-1 size-4" checked={d.slabsOn}
            onChange={(e) => setD({ ...d, slabsOn: e.target.checked, slabs: e.target.checked && d.slabs.length === 0 ? SUGGESTED_SLABS.map((s) => ({ from: String(s.from), keep: String(s.keep) })) : d.slabs })}
          />
          <span>
            <span className="font-semibold">Pay by bracket of pure gold per visit</span>
            <span className="block text-sm text-stone-600">The more pure gold a customer brings in one visit, the smaller the share you keep. While this is on, it replaces the rule for all purities above. A purity with its own rule keeps that rule in every bracket.</span>
          </span>
        </label>
        {d.slabsOn && (
          <div className="mt-3">
            <ul className="space-y-2">
              {d.slabs.map((s, i) => (
                <li key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 text-sm sm:grid-cols-[10rem_10rem_1fr_auto]">
                  <label>
                    <span className="label">From (g of pure gold)</span>
                    <input className="input" type="number" step="0.001" min="0" inputMode="decimal" value={s.from} disabled={i === 0} onChange={(e) => setSlab(i, { from: e.target.value })} />
                  </label>
                  <label>
                    <span className="label">You keep (%)</span>
                    <input className="input" type="number" step="0.01" min="0" max="100" inputMode="decimal" value={s.keep} onChange={(e) => setSlab(i, { keep: e.target.value })} />
                  </label>
                  <p className="col-span-3 text-stone-600 sm:col-span-1 sm:pb-2">
                    {slabsOk && full.slabs ? `${slabLabel(full, i)}: customer gets ${Math.round((100 - full.slabs[i].keep) * 100) / 100}% of gold value` : ""}
                  </p>
                  {i > 0 ? (
                    <button type="button" className="justify-self-end pb-2 text-sm text-red-700 underline" aria-label={`Remove bracket ${i + 1}`} onClick={() => setD({ ...d, slabs: d.slabs.filter((_, j) => j !== i) })}>Remove</button>
                  ) : <span />}
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setD({ ...d, slabs: [...d.slabs, { from: "", keep: "" }] })}>Add a bracket</button>
              <button type="button" className="btn-ghost" onClick={() => setD({ ...d, slabs: SUGGESTED_SLABS.map((s) => ({ from: String(s.from), keep: String(s.keep) })) })}>Use the 10% to 5% brackets</button>
              {full.slabs && slabsOk && (
                <div>
                  <label className="label" htmlFor="previewSlab">Show the table below for</label>
                  <select className="input" id="previewSlab" value={previewAt} onChange={(e) => setPreview(Number(e.target.value))}>
                    {full.slabs.map((_, i) => <option key={i} value={i}>{slabLabel(full, i)}</option>)}
                  </select>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-semibold">Payout by purity{full.slabs && slabsOk ? `: ${slabLabel(full, previewAt).toLowerCase()}` : ""}</h2>
          <div className="flex flex-wrap items-end gap-2">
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
        {/* Phones: each purity is a card with every value and the toggle visible. Wider screens: one row each. */}
        <div className={`hidden gap-2 border-b border-stone-200 pb-2 sm:grid ${COLS}`}>
          <span className="th px-0">Karat</span><span className="th px-0">Gold %</span><span className="th px-0">Rule</span><span className="th px-0">Value</span>
          <span className="th num px-0">We pay / g</span><span className="th num px-0">You keep</span><span className="th px-0">On board</span><span />
        </div>
        <ul>
          {d.bands.map((b, i) => {
            const band = cfg.bands[i];
            const ok = previewOk && Number.isFinite(band.fineness) && (band.mode === "inherit" || Number.isFinite(band.value));
            const k = b.karat || "New";
            return (
              <li key={i} className={`grid grid-cols-2 items-end gap-2 border-b border-stone-100 py-3 text-sm sm:items-center sm:py-2 ${COLS}`}>
                <label>
                  <span className="label sm:sr-only">Karat</span>
                  <input className="input" type="number" step="0.5" min="1" max="24" value={b.karat} onChange={(e) => {
                    // Fill the gold content from the karat unless the owner has typed their own figure.
                    const auto = b.fineness === "" || num(b.fineness) === finenessForKarat(num(b.karat));
                    const kNew = num(e.target.value);
                    setBand(i, { karat: e.target.value, ...(auto && kNew > 0 && kNew <= 24 ? { fineness: String(finenessForKarat(kNew)) } : {}) });
                  }} />
                </label>
                <label>
                  <span className="label sm:sr-only">{k}K gold percent</span>
                  <input className="input" type="number" step="0.01" min="0" max="100" value={b.fineness} onChange={(e) => setBand(i, { fineness: e.target.value })} />
                </label>
                <label className={b.mode === "inherit" ? "col-span-2 sm:col-span-1" : ""}>
                  <span className="label sm:sr-only">{k}K rule</span>
                  <select className="input" value={b.mode} onChange={(e) => setBand(i, { mode: e.target.value as BandMode, value: "" })}>
                    {(Object.keys(MODE_LABEL) as BandMode[]).map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
                  </select>
                </label>
                {b.mode !== "inherit" ? (
                  <label>
                    <span className="label sm:sr-only">{k}K value</span>
                    <input className="input" type="number" step="0.01" min="0" inputMode="decimal" value={b.value} onChange={(e) => setBand(i, { value: e.target.value })} />
                  </label>
                ) : <span className="hidden sm:block" />}
                <p className="sm:text-right">
                  <span className="block text-xs text-stone-500 sm:hidden">We pay per gram</span>
                  <span className="font-semibold tabular-nums">{ok ? rs(bandPayoutPerGram(cfg, band)) : "—"}</span>
                </p>
                <p className="text-right">
                  <span className="block text-xs text-stone-500 sm:hidden">You keep</span>
                  <span className="tabular-nums text-stone-600">{ok ? bandKeepPercent(cfg, band).toFixed(2) + "%" : "—"}</span>
                </p>
                <label className="flex items-center gap-2">
                  <input type="checkbox" className="size-4" checked={b.visible} onChange={(e) => setBand(i, { visible: e.target.checked })} />
                  <span className="sm:sr-only">Show {k}K on the public board</span>
                </label>
                <button type="button" className="justify-self-end text-sm text-red-700 underline" aria-label={`Remove ${k}K`} onClick={() => setD({ ...d, bands: d.bands.filter((_, j) => j !== i) })}>Remove</button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="btn-ghost mt-3" onClick={() => setD({ ...d, bands: [...d.bands, { karat: "", fineness: "", mode: "inherit", value: "", visible: true }] })}>
          Add a purity
        </button>
      </section>

      <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 -mx-3 border-t border-stone-200 bg-white/95 px-3 py-2 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        {(problem || serverError) && <p role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{serverError ?? problem}</p>}
        <button className="btn" disabled={pending || !!problem}>{pending ? "Publishing" : "Publish rates"}</button>
        <p className="mt-1 text-xs text-stone-500">Publishing updates the public board and open quotes for this store. Signed tickets keep the rates they were signed on.</p>
      </div>
    </form>
  );
}
