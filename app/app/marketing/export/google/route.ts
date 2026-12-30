import { requireUser } from "@/lib/auth";
import { loadSignedConversions } from "@/lib/conversion-data";
import { googleConversionCsv } from "@/lib/conversions";
import { viewStoreId } from "@/lib/scope";

export async function GET() {
  const user = await requireUser(["owner", "marketing"]);
  const csv = googleConversionCsv(await loadSignedConversions(await viewStoreId(user)));
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": "attachment; filename=\"google-offline-conversions.csv\"",
      "Cache-Control": "private, no-store",
    },
  });
}
