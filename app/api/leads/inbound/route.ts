import { query } from "@/lib/db";
import { leadFromInboundBody, logInbound, storeIdForPincode, upsertLead } from "@/lib/intake";
import { checkSharedSecret } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** WhatsApp, Meta Lead Ads, or cloud telephony. Authorization: Bearer LEAD_WEBHOOK_SECRET. Empty secret is refused. */
export async function POST(req: Request) {
  const auth = checkSharedSecret(req, "LEAD_WEBHOOK_SECRET");
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const parsed = leadFromInboundBody(body);
  if (!parsed.phone) return Response.json({ error: "phone required" }, { status: 400 });
  const storeId = await storeIdForPincode(query, parsed.pincode);
  const leadId = await upsertLead(query, {
    storeId,
    name: parsed.name,
    phone: parsed.phone,
    channel: parsed.channel,
    source: parsed.source,
    pincode: parsed.pincode,
    click: parsed.click,
    notes: String(body.notes ?? "").slice(0, 300),
  });
  await logInbound(query, parsed.source, body, leadId);
  return Response.json({ ok: true, lead_id: leadId, store_id: storeId, channel: parsed.channel });
}
