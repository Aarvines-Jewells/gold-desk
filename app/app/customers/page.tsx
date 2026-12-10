import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { audienceRows, personas, type CustomerFact } from "@/lib/insights";
import { viewStoreId } from "@/lib/scope";

export default async function CustomersPage() {
  const user = await requireUser(["owner", "manager"]);
  const storeId = await viewStoreId(user);
  const rows = await query<{
    key: string; name: string; visits: number; value: number; pincode: string; source: string; reason: string; consent: boolean; items: string | null;
  }>(
    `select right(regexp_replace(t.phone, '[^0-9]', '', 'g'), 10) as key,
            max(t.customer_name) as name,
            count(*)::int as visits,
            coalesce(sum(t.total) filter (where t.status = 'signed'), 0)::float8 as value,
            max(t.pincode) as pincode,
            max(t.source) as source,
            max(t.sell_reason) as reason,
            bool_or(t.marketing_consent) as consent,
            string_agg(it.description, ' ') as items
       from tickets t
       left join ticket_items it on it.ticket_id = t.id and it.stage = 'quote'
      where t.status <> 'void' and ($1::int is null or t.store_id = $1)
      group by 1
      order by value desc
      limit 200`,
    [storeId],
  );
  const facts: CustomerFact[] = rows.map((r) => ({
    phone: r.key, name: r.name, visits: r.visits, value: Number(r.value), items: (r.items ?? "").split(" ").filter(Boolean),
    purities: [], pincode: r.pincode ?? "", area: "", age: null, source: r.source ?? "", reason: r.reason ?? "", consent: r.consent,
  }));
  const groups = personas(facts);
  const audience = audienceRows(facts);
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Customers</h1>
      <p className="mb-3 text-sm text-stone-600">{facts.length} people with a ticket. {audience.length} agreed to offers and can be exported. PAN, Aadhaar and bank details are not in this list or the file.</p>
      <p className="mb-4"><a className="btn" href="/app/customers/export" download>Download the offer audience (CSV)</a></p>
      <h2 className="mb-2 font-semibold">Patterns in this data</h2>
      <ul className="mb-4 space-y-2">
        {groups.slice(0, 8).map((g) => (
          <li key={g.name} className="card text-sm">
            <p className="font-semibold">{g.name}</p>
            <p className="text-stone-600">{g.description} Value {inr(g.value)}.</p>
          </li>
        ))}
        {groups.length === 0 && <li className="card text-sm text-stone-500">Patterns appear once there are tickets.</li>}
      </ul>
      <ul className="space-y-2">
        {facts.map((c) => (
          <li key={c.phone}>
            <Link href={`/app/customers/${c.phone}`} className="card block text-sm">
              <span className="font-semibold">{c.name}</span>
              <span className="block text-stone-600">{c.visits} visit{c.visits === 1 ? "" : "s"} · {inr(c.value)} · {c.source}{c.pincode ? ` · ${c.pincode}` : ""}{c.consent ? " · offers allowed" : ""}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
