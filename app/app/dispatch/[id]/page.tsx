import { recordHandover } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SignaturePad } from "@/components/SignaturePad";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { when } from "@/lib/format";
import { notFound } from "next/navigation";

export default async function DispatchDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireUser();
  const { id } = await params;
  const { error } = await searchParams;
  const [d] = await query<{
    id: number; number: string; status: string; note: string; store: string; partner: string | null; assignee: string | null; pickup_date: string;
  }>(
    `select d.id, d.number, d.status, d.note, s.name as store, p.name as partner, u.name as assignee, d.pickup_date::text
       from dispatches d join stores s on s.id = d.store_id
       left join partners p on p.id = d.partner_id left join users u on u.id = d.assigned_to
      where d.id = $1`,
    [Number(id)],
  );
  if (!d) notFound();
  const hands = await query<{ id: number; step: string; from_name: string; to_name: string; created_at: Date; note: string }>(
    "select id, step, from_name, to_name, created_at, note from handovers where dispatch_id = $1 order by id",
    [d.id],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">{d.number}</h1>
      <p className="mb-4 text-sm text-stone-600">{d.store} · {d.status} · {d.pickup_date} · {d.assignee ?? "unassigned"} · {d.partner ?? "no refiner yet"}</p>
      <Notice error={error} />
      <p className="card mb-4 text-sm">{d.note}</p>
      <ol className="mb-4 space-y-2 text-sm">
        {hands.map((h) => (
          <li key={h.id} className="card">
            {when(h.created_at)} · {h.step === "store_to_runner" ? "Store to runner" : "Runner to refiner"} · {h.from_name} → {h.to_name}
            {h.note ? `. ${h.note}` : ""}
          </li>
        ))}
      </ol>
      {d.status !== "delivered" && d.status !== "cancelled" && (
        <form action={recordHandover} className="card space-y-3">
          <h2 className="font-semibold">Sign the hand-over</h2>
          <input type="hidden" name="dispatch_id" value={d.id} />
          <label className="text-sm">Step
            <select className="input" name="step" defaultValue={d.status === "collected" ? "runner_to_partner" : "store_to_runner"}>
              <option value="store_to_runner">Store hands the gold to the runner</option>
              <option value="runner_to_partner">Runner hands the gold to the refiner</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs">From<input className="input" name="from_name" required /></label>
            <label className="text-xs">To<input className="input" name="to_name" required /></label>
          </div>
          <label className="text-xs">Note<input className="input" name="note" /></label>
          <SignaturePad />
          <SubmitButton className="btn" pendingText="Saving…">Save the signature</SubmitButton>
        </form>
      )}
    </>
  );
}
