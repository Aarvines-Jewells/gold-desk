import { currentUser } from "@/lib/auth";
import { getBrand, getItems, getKyc, getPayments, getTicket, snapshotById } from "@/lib/data";
import { hasSlabs } from "@/lib/pricing";
import { buildSlip } from "@/lib/slip";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return new Response("Sign in first", { status: 401 });
  const id = Number((await params).id);
  const ticket = Number.isInteger(id) ? await getTicket(user, id) : null;
  if (!ticket || ticket.status !== "signed") return new Response("Not found", { status: 404 });
  const brand = await getBrand();
  // A voucher without the buyer's address and phone is not a usable purchase record.
  if (!brand.address || !brand.phone) {
    const message = user.role === "owner"
      ? "Add the business address and phone in Settings before issuing a voucher."
      : "The owner must add the business address and phone in Settings before a voucher can be issued.";
    return Response.redirect(new URL(`/app/tickets/${ticket.id}?error=${encodeURIComponent(message)}`, req.url), 303);
  }
  const base = process.env.APP_URL?.replace(/\/$/, "") || new URL(req.url).origin;
  const [items, kyc, payments, snap] = await Promise.all([
    getItems(ticket.id), getKyc(ticket.id), getPayments(ticket.id), ticket.snapshot_id ? snapshotById(ticket.snapshot_id) : null,
  ]);
  const pdf = await buildSlip(ticket, items, brand, `${base}/v/${ticket.verify_code}`, kyc, payments, snap !== null && hasSlabs(snap.config));
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${ticket.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
