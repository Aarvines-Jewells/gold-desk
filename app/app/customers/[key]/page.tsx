import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr, when } from "@/lib/format";

export default async function CustomerPage({ params }: { params: Promise<{ key: string }> }) {
  await requireUser(["owner", "manager"]);
  const { key } = await params;
  if (!/^[0-9]{10}$/.test(key)) notFound();
  const tickets = await query<{ id: number; number: string; status: string; total: number | null; created_at: Date; source: string; sell_reason: string; store: string }>(
    `select t.id, t.number, t.status, t.total, t.created_at, t.source, t.sell_reason, s.name as store
       from tickets t left join stores s on s.id = t.store_id
      where right(regexp_replace(t.phone, '[^0-9]', '', 'g'), 10) = $1
      order by t.id desc`,
    [key],
  );
  if (tickets.length === 0) notFound();
  const items = await query<{ description: string; purity: number; ticket_id: number }>(
    `select it.description, it.purity::float8 as purity, it.ticket_id
       from ticket_items it join tickets t on t.id = it.ticket_id
      where right(regexp_replace(t.phone, '[^0-9]', '', 'g'), 10) = $1 and it.stage = 'quote'`,
    [key],
  );
  const name = await query<{ customer_name: string }>(
    `select customer_name from tickets where right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $1 order by id desc limit 1`,
    [key],
  );
  const signed = tickets.filter((t) => t.status === "signed");
  const value = signed.reduce((s, t) => s + (t.total ?? 0), 0);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">{name[0]?.customer_name}</h1>
      <p className="mb-4 text-sm text-stone-600">{key} · {signed.length} purchase{signed.length === 1 ? "" : "s"} · {inr(value)} · {tickets.length > signed.length ? `${tickets.length - signed.length} not completed` : "every visit completed"}</p>
      <p className="mb-4 text-sm text-stone-600">Items: {items.map((i) => `${i.description} (${Number(i.purity).toFixed(0)}%)`).join(", ") || "none recorded"}</p>
      <ul className="space-y-2">
        {tickets.map((t) => (
          <li key={t.id}>
            <Link href={`/app/tickets/${t.id}`} className="card block text-sm">
              <span className="font-semibold text-amber-800">{t.number}</span> · {t.status} · {t.store}
              <span className="block text-stone-600">{when(t.created_at)} · {t.source}{t.sell_reason ? ` · ${t.sell_reason}` : ""}{t.total ? ` · ${inr(t.total)}` : ""}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
