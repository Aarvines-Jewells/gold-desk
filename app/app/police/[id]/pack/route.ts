import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { SENIOR, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { audit } from "@/lib/server";

/** A records pack for a written police notice. It does not include risk flags or STR notes. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser(SENIOR);
  const { id } = await ctx.params;
  const [e] = await query<{ station: string; officer_name: string; officer_rank: string; fir_number: string; notice_type: string; asked_on: string; items_asked: string }>(
    "select station, officer_name, officer_rank, fir_number, notice_type, asked_on::text, items_asked from police_enquiries where id = $1",
    [Number(id)],
  );
  if (!e) return new Response("Not found", { status: 404 });
  const tickets = await query<{ number: string; customer_name: string; phone: string; status: string; total: number | null; seized: Date | null }>(
    `select t.number, t.customer_name, t.phone, t.status, t.total, t.seized_at as seized
       from police_enquiry_tickets x join tickets t on t.id = x.ticket_id where x.enquiry_id = $1`,
    [Number(id)],
  );
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  let y = 800;
  const line = (s: string, size = 11) => { page.drawText(s.slice(0, 100), { x: 40, y, size, font, color: rgb(0.1, 0.1, 0.1) }); y -= size + 6; };
  line("Aarvines Jewells — records for a police request", 14);
  line(`${e.asked_on}  ${e.station}`);
  line(`${e.officer_rank} ${e.officer_name}`);
  line(`Reference ${e.fir_number}  (${e.notice_type})`);
  line(e.items_asked || "Items as described on the notice.");
  y -= 8;
  line("Matching purchases", 12);
  for (const t of tickets) line(`${t.number}  ${t.customer_name}  ${t.phone}  ${t.status}  Rs ${t.total ?? 0}${t.seized ? "  SEIZED" : ""}`);
  if (tickets.length === 0) line("No ticket has been linked yet.");
  line("KYC photographs and the purchase voucher are on each ticket in Gold Desk.");
  await query(
    "insert into record_exports (kind, notice_ref, recipient, row_count, user_id) values ('police-pack',$1,$2,$3,$4)",
    [e.fir_number, e.station, tickets.length, user.id],
  );
  await audit(user.id, "Police records pack downloaded", `Notice ${e.fir_number}, ${tickets.length} tickets, for ${e.station}.`);
  const bytes = await pdf.save();
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="police-${e.fir_number.replace(/[^\w.-]+/g, "_")}.pdf"` },
  });
}
