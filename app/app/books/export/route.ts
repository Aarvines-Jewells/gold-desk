import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { gstrSalesCsv, tallyXml, zohoCsv } from "@/lib/exports";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export async function GET(req: Request) {
  const user = await requireUser(["owner", "accountant"]);
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind");
  const to = url.searchParams.get("to") ?? todayIST();
  const from = url.searchParams.get("from") ?? to.slice(0, 8) + "01";
  const storeId = await viewStoreId(user);
  if (kind === "gstr") {
    const rows = await query<{ number: string; day: string; buyer_name: string; buyer_gstin: string | null; hsn: string; taxable: number; gst: number; total: number }>(
      `select number, to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, buyer_name, buyer_gstin, hsn,
              taxable::float8 as taxable, (cgst+sgst+igst)::float8 as gst, total::float8 as total
         from invoices where status = 'issued' and type = 'bullion_sale'
           and (created_at at time zone 'Asia/Kolkata')::date between $1::date and $2::date
           and (($3::int is null and coalesce((select is_test from stores where id = invoices.store_id), false) = false) or store_id = $3)`,
      [from, to, storeId],
    );
    return file(gstrSalesCsv(rows.map((r) => ({
      number: r.number, date: r.day, buyer: r.buyer_name, gstin: r.buyer_gstin ?? "", hsn: r.hsn,
      taxable: Number(r.taxable), gst: Number(r.gst), total: Number(r.total),
    }))), "text/csv", `gstr-sales-${from}.csv`);
  }
  const lines = await query<{ id: number; day: string; memo: string; name: string; debit: number; credit: number }>(
    `select j.id, j.entry_date::text as day, j.memo, a.name, l.debit::float8 as debit, l.credit::float8 as credit
       from journals j join journal_lines l on l.journal_id = j.id join accounts a on a.id = l.account_id
      where j.entry_date between $1::date and $2::date
        and (($3::int is null and coalesce((select is_test from stores where id = j.store_id), false) = false) or j.store_id = $3)
      order by j.id, l.id`,
    [from, to, storeId],
  );
  if (kind === "zoho") {
    return file(zohoCsv(lines.map((l) => ({ date: l.day, account: l.name, debit: Number(l.debit), credit: Number(l.credit), memo: l.memo }))), "text/csv", `zoho-${from}.csv`);
  }
  const grouped = new Map<number, { date: string; memo: string; lines: { name: string; debit: number; credit: number }[] }>();
  for (const l of lines) {
    const g = grouped.get(l.id) ?? { date: l.day, memo: l.memo, lines: [] };
    g.lines.push({ name: l.name, debit: Number(l.debit), credit: Number(l.credit) });
    grouped.set(l.id, g);
  }
  return file(tallyXml([...grouped.values()]), "application/xml", `tally-${from}.xml`);
}

function file(body: string, type: string, name: string) {
  return new Response(body, {
    headers: { "Content-Type": `${type}; charset=utf-8`, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "private, no-store" },
  });
}
