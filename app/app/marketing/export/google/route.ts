import { requireUser } from "@/lib/auth";
import { googleConversionCsv, type ConversionRow } from "@/lib/conversions";
import { query } from "@/lib/db";
import { conversionFacts } from "@/lib/intake";
import { viewStoreId } from "@/lib/scope";

export async function GET() {
  const user = await requireUser(["owner"]);
  const facts = await conversionFacts(query, await viewStoreId(user));
  const rows: ConversionRow[] = facts.map((r) => ({
    gclid: r.gclid, gbraid: r.gbraid, wbraid: r.wbraid, fbclid: r.fbclid, phone: r.phone,
    conversionName: "Gold sale signed",
    conversionTime: new Date(r.signed_at).toISOString().replace("T", " ").slice(0, 19),
    conversionValue: Number(r.total) || 0, currency: "INR", channel: r.channel, ticketNumber: r.ticket_number,
  }));
  return new Response(googleConversionCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"google-ads-offline-conversions.csv\"",
      "Cache-Control": "private, no-store",
    },
  });
}
