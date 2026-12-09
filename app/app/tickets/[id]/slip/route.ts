import { currentUser } from "@/lib/auth";
import { getBrand, getItems, getTicket } from "@/lib/data";
import { buildSlip } from "@/lib/slip";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const id = Number((await params).id);
  const ticket = Number.isInteger(id) ? await getTicket(user, id) : null;
  if (!ticket || ticket.status !== "signed") return new Response("Not found", { status: 404 });
  const base = process.env.APP_URL?.replace(/\/$/, "") || new URL(req.url).origin;
  const pdf = await buildSlip(ticket, await getItems(ticket.id), await getBrand(), `${base}/v/${ticket.verify_code}`);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${ticket.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
