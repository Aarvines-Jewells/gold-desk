import { query } from "@/lib/db";
import { bookInboundAppointment } from "@/lib/intake";
import { checkSharedSecret } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** ElevenLabs (or WhatsApp bot) books a store or doorstep visit during a live call. */
export async function POST(req: Request) {
  const secretName = (process.env.AI_AGENT_SECRET ?? "").trim() ? "AI_AGENT_SECRET" : "LEAD_WEBHOOK_SECRET";
  const auth = checkSharedSecret(req, secretName, ["x-ai-agent-secret"]);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const booked = await bookInboundAppointment(query, body);
  if ("error" in booked) return Response.json({ error: booked.error }, { status: booked.status });
  return Response.json({
    ok: true,
    appointment_id: booked.appointmentId,
    lead_id: booked.leadId,
    visit_type: booked.visitType,
    slot_at: booked.slotAt,
    store: {
      code: booked.store.code,
      name: booked.store.name,
      address: booked.store.address,
      phone: booked.store.phone,
      hours: booked.store.hours,
    },
    confirmation: `${booked.visitType === "doorstep" ? "Doorstep visit" : "Store visit"} booked at ${booked.store.name} for ${booked.slotAt}.`,
  });
}
