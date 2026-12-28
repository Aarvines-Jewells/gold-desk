import { query } from "@/lib/db";
import { mapChannel, readClickIds } from "@/lib/channels";
import { captureLead, logInbound } from "@/lib/lead-capture";
import { authResponse, requireSharedSecret } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** WhatsApp, Meta, Google, GMB or telephony. Header Authorization: Bearer LEAD_WEBHOOK_SECRET. */
export async function POST(req: Request) {
  const auth = requireSharedSecret(req, "LEAD_WEBHOOK_SECRET");
  if (!auth.ok) return authResponse(auth);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const source = String(body.source ?? body.channel ?? "whatsapp").slice(0, 40);
  const channel = mapChannel(String(body.channel ?? source), mapChannel(source));
  const saved = await captureLead(query, {
    name: String(body.name ?? body.full_name ?? "Lead"),
    phone: String(body.phone ?? body.mobile ?? ""),
    channel,
    source,
    pincode: String(body.pincode ?? ""),
    dialled: String(body.to ?? body.called_number ?? body.CallTo ?? ""),
    clicks: readClickIds(body),
    notes: String(body.notes ?? ""),
    consent: body.marketing_consent === true,
  });
  if ("error" in saved) return Response.json({ error: saved.error }, { status: 400 });
  await logInbound(query, source, body, saved.leadId);
  return Response.json({ ok: true, lead_id: saved.leadId, store_id: saved.storeId, channel: saved.channel });
}
