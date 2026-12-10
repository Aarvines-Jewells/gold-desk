import { removeItem } from "@/app/actions";
import type { Item } from "@/lib/data";
import { inr, inr2 } from "@/lib/format";
import { describeRule, type ItemQuote } from "@/lib/pricing";
import { densityLow, minDensity, readingStats } from "@/lib/rules";

const TESTED: Record<Item["purity_source"], string> = { xrf: "XRF", hallmark: "hallmark", touchstone: "touchstone" };

function Remove({ ticketId, item }: { ticketId: number; item: Item }) {
  return (
    <form action={removeItem}>
      <input type="hidden" name="ticket_id" value={ticketId} />
      <input type="hidden" name="item_id" value={item.id} />
      <button className="text-sm text-red-700 underline" aria-label={`Remove ${item.description}`}>Remove</button>
    </form>
  );
}

/**
 * A list of weighed items with their payout. Phones get one stacked card per item so the
 * rate and payout are never off-screen; wider screens get a table.
 */
export function ItemsBlock({
  items, quotes, total, totalLabel, removableOn, showStones = true, empty, readingSpread,
}: {
  /** Readings further apart than this many percentage points are flagged. */
  readingSpread: number;
  items: Item[];
  quotes: (ItemQuote | null)[];
  total: number | null;
  totalLabel: string;
  /** Ticket id, when the items may still be removed. */
  removableOn?: number;
  showStones?: boolean;
  empty: string;
}) {
  if (items.length === 0) return <p className="text-sm text-stone-500">{empty}</p>;
  const paidAs = (q: ItemQuote) => `${q.bandKarat}K band: ${describeRule(q.rule)}`;
  /** How the item was weighed and tested: the checks that back up the figures in a dispute. */
  const Proof = ({ it }: { it: Item }) => {
    const r = it.readings ?? [];
    const spread = r.length > 1 ? readingStats(r).spread : 0;
    const x = it.extra_tests;
    if (it.weigh_2 === null && !it.photo_file && r.length < 2 && !x) return null;
    return (
      <p className="mt-1 text-xs text-stone-500">
        {it.weigh_2 !== null && <>Second weighing {it.weigh_2.toFixed(3)} g{it.scale_label ? ` on ${it.scale_label}` : ""}. </>}
        {r.length > 1 && <>Readings {r.map((x) => x.toFixed(2)).join(", ")}%{it.xrf_label ? ` on ${it.xrf_label}` : ""}. </>}
        {spread > readingSpread && <span className="font-semibold text-red-700">Readings are {spread.toFixed(2)} points apart: test again. </span>}
        {x?.density !== undefined && (
          densityLow(it.purity, x.density)
            ? <span className="font-semibold text-red-700">Density {x.density.toFixed(2)}, below the {minDensity(it.purity).toFixed(2)} expected for solid gold of this purity: look closer and record a red flag. </span>
            : <>Density {x.density.toFixed(2)} (about {minDensity(it.purity).toFixed(2)} or more expected). </>
        )}
        {x?.cut === "pass" && <>Cut test passed. </>}
        {x?.cut === "fail" && <span className="font-semibold text-red-700">Cut test FAILED: different metal inside. </span>}
        {x?.note && <>{x.note}. </>}
        {it.photo_file && <a className="text-amber-800 underline" href={`/app/files/${it.photo_file}`} target="_blank">Photo</a>}
      </p>
    );
  };
  return (
    <>
      <ul className="space-y-3 sm:hidden">
        {items.map((it, i) => {
          const q = quotes[i];
          return (
            <li key={it.id} className="rounded-lg border border-stone-200 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold">{it.description}</span>
                {removableOn !== undefined && <Remove ticketId={removableOn} item={it} />}
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
                {showStones && <><dt className="text-stone-500">Gross / stones</dt><dd className="num">{it.gross_weight.toFixed(2)} g / {it.deduct_weight.toFixed(2)} g</dd></>}
                <dt className="text-stone-500">Net weight</dt><dd className="num font-semibold">{it.net_weight.toFixed(2)} g</dd>
                <dt className="text-stone-500">Purity ({TESTED[it.purity_source]})</dt><dd className="num">{it.purity.toFixed(2)}%</dd>
                {q && <>
                  <dt className="text-stone-500">Rate per gram</dt><dd className="num">{inr2(q.ratePerGram)}</dd>
                  <dt className="font-semibold">Payout</dt><dd className="num text-base font-bold">{inr(q.payout)}</dd>
                </>}
              </dl>
              {q && <p className="mt-1 text-xs text-stone-500">{paidAs(q)}</p>}
              <Proof it={it} />
            </li>
          );
        })}
        {total !== null && (
          <li className="flex items-baseline justify-between gap-2 px-1">
            <span className="font-semibold">{totalLabel}</span>
            <span className="shrink-0 whitespace-nowrap text-lg font-bold tabular-nums text-amber-800">{inr(total)}</span>
          </li>
        )}
      </ul>

      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead className="border-b border-stone-200">
            <tr>
              <th className="th">Item</th>
              {showStones && <><th className="th num">Gross g</th><th className="th num">Stones g</th></>}
              <th className="th num">Net g</th><th className="th num">Purity %</th><th className="th">Paid as</th>
              <th className="th num">Rate/g</th><th className="th num">Payout</th>{removableOn !== undefined && <th className="th" />}
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => {
              const q = quotes[i];
              return (
                <tr key={it.id} className="border-b border-stone-100">
                  <td className="td">{it.description}<br /><span className="text-xs text-stone-500">tested by {TESTED[it.purity_source]}</span><Proof it={it} /></td>
                  {showStones && <><td className="td num">{it.gross_weight.toFixed(2)}</td><td className="td num">{it.deduct_weight.toFixed(2)}</td></>}
                  <td className="td num font-semibold">{it.net_weight.toFixed(2)}</td>
                  <td className="td num">{it.purity.toFixed(2)}</td>
                  <td className="td">{q ? <>{it.purity.toFixed(2)}% in the {q.bandKarat}K band<br /><span className="text-xs text-stone-500">{describeRule(q.rule)}</span></> : ""}</td>
                  <td className="td num">{q ? inr2(q.ratePerGram) : ""}</td>
                  <td className="td num font-semibold">{q ? inr(q.payout) : ""}</td>
                  {removableOn !== undefined && <td className="td"><Remove ticketId={removableOn} item={it} /></td>}
                </tr>
              );
            })}
          </tbody>
          {total !== null && (
            <tfoot>
              <tr>
                <td className="td font-semibold" colSpan={showStones ? 7 : 5}>{totalLabel}</td>
                <td className="td num text-lg font-bold text-amber-800">{inr(total)}</td>
                {removableOn !== undefined && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}
