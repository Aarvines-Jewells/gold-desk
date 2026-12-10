import { SENIOR, requireUser } from "@/lib/auth";
import { getTicket } from "@/lib/data";
import { query } from "@/lib/db";
import { audit } from "@/lib/server";

/**
 * Serves a stored photo. ID and customer photos go only to the owner or a manager, and each view is recorded.
 * Item photos go to anyone who may open the ticket.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const [file] = Number.isInteger(id)
    ? await query<{ kind: string; mime: string; b64: string; number: string; ticket_id: number }>(
        `select f.kind, f.mime, encode(f.data, 'base64') as b64, t.number, f.ticket_id
           from files f join tickets t on t.id = f.ticket_id where f.id = $1`,
        [id],
      )
    : [];
  if (!file) return new Response("Not found", { status: 404 });
  if (file.kind === "item_photo") {
    if (!(await getTicket(user, file.ticket_id))) return new Response("Not found", { status: 404 });
  } else {
    if (!SENIOR.includes(user.role)) return new Response("Not found", { status: 404 });
    await audit(user.id, file.kind === "id_image" ? "ID photo viewed" : "Customer photo viewed", file.number);
  }
  return new Response(Buffer.from(file.b64, "base64"), {
    headers: { "Content-Type": file.mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
