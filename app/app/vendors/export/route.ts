import { requireUser } from "@/lib/auth";
import { itcCsv } from "@/lib/ap-rules";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

export async function GET() {
  const user = await requireUser(["owner", "accountant", "area_manager"]);
  const storeId = await viewStoreId(user);
  const rows = await query<{
    invoice_no: string; invoice_on: string; vendor: string; gstin: string;
    taxable: number; cgst: number; sgst: number; igst: number; tds: number; net_payable: number;
  }>(
    `select b.invoice_no, b.invoice_on::text, v.name as vendor, v.gstin, b.taxable::float8 as taxable,
            b.cgst::float8 as cgst, b.sgst::float8 as sgst, b.igst::float8 as igst, b.tds::float8 as tds, b.net_payable::float8 as net_payable
       from vendor_bills b join vendors v on v.id = b.vendor_id
      where b.status in ('approved','paid') and ($1::int is null or b.store_id = $1 or b.store_id is null)
      order by b.invoice_on, b.id`,
    [storeId],
  );
  const csv = itcCsv(rows.map((r) => ({
    invoice_no: r.invoice_no, invoice_on: r.invoice_on, vendor: r.vendor, gstin: r.gstin,
    taxable: Number(r.taxable), cgst: Number(r.cgst), sgst: Number(r.sgst), igst: Number(r.igst),
    tds: Number(r.tds), net_payable: Number(r.net_payable),
  })));
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="itc-${todayIST()}.csv"`,
    },
  });
}
