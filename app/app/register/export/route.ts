import { SENIOR, requireUser } from "@/lib/auth";
import { purchaseRegister } from "@/lib/data";
import { query } from "@/lib/db";
import { viewStoreId } from "@/lib/scope";
import { readRange, registerCsv } from "@/lib/register";
import { audit } from "@/lib/server";

export async function GET(req: Request) {
  const user = await requireUser(SENIOR);
  const url = new URL(req.url);
  const { from, to } = readRange(url.searchParams.get("from") ?? undefined, url.searchParams.get("to") ?? undefined);
  const notice = (url.searchParams.get("notice") ?? "").trim().slice(0, 80);
  const recipient = (url.searchParams.get("recipient") ?? "").trim().slice(0, 120);
  if (notice.length < 2 || recipient.length < 2) {
    return new Response("A police or auditor export needs the notice reference and who it is being given to.", { status: 400 });
  }
  const rows = await purchaseRegister(from, to, await viewStoreId(user));
  await query(
    "insert into record_exports (kind, notice_ref, recipient, row_count, user_id) values ('register',$1,$2,$3,$4)",
    [notice, recipient, rows.length, user.id],
  );
  await audit(user.id, "Purchase register downloaded", `${from} to ${to}, ${rows.length} rows, notice ${notice}, for ${recipient}.`);
  return new Response(registerCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="purchase-register-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
