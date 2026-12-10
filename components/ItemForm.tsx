"use client";

import { useActionState } from "react";
import { addItem } from "@/app/actions";
import { PhotoInput } from "./PhotoInput";

type Choice = { id: number; label: string };

/** Adds a weighed and tested item to a draft, or a melted bar to a ticket that is out for melting. */
export function ItemForm({
  ticketId, melt, scales, xrfs,
}: { ticketId: number; melt: boolean; scales: Choice[]; xrfs: Choice[] }) {
  const [state, action, pending] = useActionState(addItem, null);
  const v = state?.values ?? {};
  return (
    <>
      {state?.error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      <form action={action} className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        <input type="hidden" name="ticket_id" value={ticketId} />
        {/* The key brings typed values back after a rejected save. The photo sits outside it and is kept. */}
        <div className="contents" key={JSON.stringify(v)}>
          <div className="col-span-2">
            <label className="label" htmlFor="description">Description</label>
            <input className="input" id="description" name="description" required minLength={2} maxLength={80}
              placeholder={melt ? "Melted bar" : "Chain, bangle, ring"} defaultValue={v.description ?? (melt ? "Melted bar" : "")} />
          </div>
          <div>
            <label className="label" htmlFor="gross_weight">{melt ? "Weight after melt (g)" : "Gross weight (g)"}</label>
            <input className="input" id="gross_weight" name="gross_weight" type="number" step="0.001" min="0.001" max="5000" inputMode="decimal" required defaultValue={v.gross_weight} />
          </div>
          <div>
            <label className="label" htmlFor="weigh_2">Second weighing (g)</label>
            <input className="input" id="weigh_2" name="weigh_2" type="number" step="0.001" min="0.001" max="5000" inputMode="decimal" required defaultValue={v.weigh_2} />
          </div>
          {!melt && (
            <div>
              <label className="label" htmlFor="deduct_weight">Stones etc. (g)</label>
              <input className="input" id="deduct_weight" name="deduct_weight" type="number" step="0.001" min="0" max="5000" inputMode="decimal" defaultValue={v.deduct_weight ?? "0"} required />
            </div>
          )}
          {scales.length > 0 && (
            <div>
              <label className="label" htmlFor="scale_id">Scale</label>
              <select className="input" id="scale_id" name="scale_id" defaultValue={v.scale_id ?? scales[0].id} required>
                {scales.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </div>
          )}
          <div>
            <label className="label" htmlFor="purity">Purity reading 1 (%)</label>
            <input className="input" id="purity" name="purity" type="number" step="0.01" min="0.01" max="100" inputMode="decimal" required defaultValue={v.purity} />
          </div>
          <div>
            <label className="label" htmlFor="purity_2">Reading 2 (optional)</label>
            <input className="input" id="purity_2" name="purity_2" type="number" step="0.01" min="0.01" max="100" inputMode="decimal" defaultValue={v.purity_2} />
          </div>
          <div>
            <label className="label" htmlFor="purity_3">Reading 3 (optional)</label>
            <input className="input" id="purity_3" name="purity_3" type="number" step="0.01" min="0.01" max="100" inputMode="decimal" defaultValue={v.purity_3} />
          </div>
          <div>
            <label className="label" htmlFor="purity_source">Tested by</label>
            <select className="input" id="purity_source" name="purity_source" defaultValue={v.purity_source ?? "xrf"}>
              <option value="xrf">XRF</option><option value="hallmark">Hallmark</option><option value="touchstone">Touchstone</option>
            </select>
          </div>
          {xrfs.length > 0 && (
            <div>
              <label className="label" htmlFor="xrf_id">XRF machine</label>
              <select className="input" id="xrf_id" name="xrf_id" defaultValue={v.xrf_id ?? xrfs[0].id}>
                {xrfs.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
              </select>
            </div>
          )}
        </div>
        <div className="col-span-2 sm:col-span-3">
          <PhotoInput name="item_photo" label={melt ? "Photo of the bar on the scale" : "Photo of the item on the scale"} camera="environment" onFile={false} />
        </div>
        <p className="col-span-2 text-xs text-stone-500 sm:col-span-6">Weigh twice with the customer watching the display. With more than one purity reading, the payout uses their average.</p>
        <div className="col-span-2 sm:col-span-6">
          <button className="btn" disabled={pending} aria-busy={pending}>{pending ? "Adding…" : melt ? "Add melt result" : "Add item"}</button>
        </div>
      </form>
    </>
  );
}
