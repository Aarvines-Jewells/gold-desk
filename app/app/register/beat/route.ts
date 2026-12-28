import { COMPLIANCE_DESK, requireUser } from "@/lib/auth";
import { purchaseRegister } from "@/lib/data";
import { query } from "@/lib/db";
import { viewStoreId } from "@/lib/scope";
import { readRange } from "@/lib/register";
import { beatRegisterCsv, beatRegisterPdf, type BeatRow } from "@/lib/police-register";
import { audit } from "@/lib/server";

export async function GET(req: Request) {
  const user = await requireUser(COMPLIANCE_DESK);
  const url = new URL(req.url);
  const { from, to } = readRange(url.searchParams.get("from") ?? undefined, url.searchParams.get("to") ?? undefined);
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const storeId = await viewStoreId(user);
  const rows = await purchaseRegister(from, to, storeId);
  const extra = await query<{ id: number; cctv_camera: string | null; cctv_nvr: string | null; cctv_clip: string | null }>(
    `select id, cctv_camera, cctv_nvr, cctv_clip from tickets where id = any($1::int[])`,
    [rows.map((r) => r.id)],
  );
  const map = new Map(extra.map((e) => [e.id, e]));
  const beat: BeatRow[] = rows.filter((r) => r.status === "signed").map((r) => ({
    signed_at: r.signed_at, number: r.number, legal_name: r.legal_name, customer_name: r.customer_name,
    phone: r.phone, address: r.address, items: r.items, gross: r.gross, total: r.total, staff: r.staff,
    cctv_camera: map.get(r.id)?.cctv_camera ?? null, cctv_nvr: map.get(r.id)?.cctv_nvr ?? null, cctv_clip: map.get(r.id)?.cctv_clip ?? null,
  }));
  await query("insert into record_exports (kind, notice_ref, recipient, row_count, user_id) values ('beat',$1,$2,$3,$4)", [
    url.searchParams.get("notice") ?? "beat", url.searchParams.get("recipient") ?? "station", beat.length, user.id,
  ]);
  await audit(user.id, "Beat register downloaded", `${from} to ${to}, ${beat.length} rows, ${format}`);
  if (format === "pdf") {
    const pdf = await beatRegisterPdf(beat, "Store", from, to);
    return new Response(Buffer.from(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="beat-register-${from}-to-${to}.pdf"` },
    });
  }
  return new Response(beatRegisterCsv(beat), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="beat-register-${from}-to-${to}.csv"` },
  });
}
