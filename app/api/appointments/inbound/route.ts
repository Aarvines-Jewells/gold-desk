import { bookAgentAppointment } from "@/lib/appointments-agent";
import { query } from "@/lib/db";
import { authResponse, requireSharedSecret } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** ElevenLabs (or another calling agent) books a store or doorstep visit during a live call. */
export async function POST(req: Request) {
  const auth = requireSharedSecret(req, "AI_AGENT_SECRET");
  if (!auth.ok) return authResponse(auth);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const booked = await bookAgentAppointment(query, body);
  if ("error" in booked) return Response.json({ error: booked.error }, { status: booked.status });
  return Response.json({
    ok: true,
    appointment_id: booked.appointmentId,
    lead_id: booked.leadId,
    confirmation: {
      name: booked.name,
      phone: booked.phone,
      slot_at: booked.slotAt,
      visit_type: booked.visitType,
      store: {
        code: booked.store.code,
        name: booked.store.name,
        address: booked.store.address,
        phone: booked.store.phone,
        hours: booked.store.hours,
        pincode: booked.store.pincode,
      },
    },
  });
}
