import { SENIOR, requireUser } from "@/lib/auth";
import { purchaseRegister } from "@/lib/data";
import { viewStoreId } from "@/lib/scope";
import { readRange, registerCsv } from "@/lib/register";
import { audit } from "@/lib/server";

export async function GET(req: Request) {
  const user = await requireUser(SENIOR);
  const url = new URL(req.url);
  const { from, to } = readRange(url.searchParams.get("from") ?? undefined, url.searchParams.get("to") ?? undefined);
  const rows = await purchaseRegister(from, to, await viewStoreId(user));
  await audit(user.id, "Purchase register downloaded", `${from} to ${to}, ${rows.length} rows`);
  return new Response(registerCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="purchase-register-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
