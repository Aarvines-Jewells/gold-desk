import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { AUDIENCE_COLUMNS, audienceRows, type CustomerFact } from "@/lib/insights";
import { toCsv } from "@/lib/register";
import { viewStoreId } from "@/lib/scope";

export async function GET() {
  const user = await requireUser(["owner", "manager"]);
  const storeId = await viewStoreId(user);
  const rows = await query<{ key: string; name: string; value: number; pincode: string; source: string; consent: boolean }>(
    `select right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) as key, max(customer_name) as name,
            coalesce(sum(total) filter (where status = 'signed'), 0)::float8 as value,
            max(pincode) as pincode, max(source) as source, bool_or(marketing_consent) as consent
       from tickets
      where status <> 'void' and ($1::int is null or store_id = $1)
      group by 1`,
    [storeId],
  );
  const facts: CustomerFact[] = rows.map((r) => ({
    phone: r.key, name: r.name, visits: 1, value: Number(r.value), items: [], purities: [],
    pincode: r.pincode ?? "", area: "", age: null, source: r.source ?? "", reason: "", consent: r.consent,
  }));
  const audience = audienceRows(facts);
  const csv = toCsv([...AUDIENCE_COLUMNS], audience.map((r) => AUDIENCE_COLUMNS.map((c) => r[c])));
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"audience-offers-only.csv\"",
      "Cache-Control": "private, no-store",
    },
  });
}
