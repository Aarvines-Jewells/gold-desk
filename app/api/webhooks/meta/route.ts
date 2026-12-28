import { query } from "@/lib/db";
import { defaultStoreId, logInbound, storeIdForPincode, upsertLead } from "@/lib/intake";
import {
  fetchMetaLead, fieldsFromLeadRecord, metaObjectKind, mockLeadFromPayload,
  parseInstagramMessages, parseLeadgenEvents, parseWhatsAppMessages,
} from "@/lib/meta";
import { metaChallenge, requiredSecret, verifyMetaSignature } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** Meta hub.verify_token handshake for Lead Ads, WhatsApp Cloud and Instagram. */
export async function GET(req: Request) {
  const token = requiredSecret("META_WEBHOOK_VERIFY_TOKEN");
  if (!token.ok) return Response.json({ error: token.error }, { status: token.status });
  const result = metaChallenge(new URL(req.url), token.secret);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return new Response(result.challenge, { status: 200, headers: { "content-type": "text/plain" } });
}

export async function POST(req: Request) {
  const secret = requiredSecret("META_APP_SECRET");
  if (!secret.ok) return Response.json({ error: secret.error }, { status: secret.status });
  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), secret.secret)) {
    return Response.json({ error: "invalid signature" }, { status: 401 });
  }
  let payload: Record<string, unknown> = {};
  try { payload = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { payload = {}; }

  const created: number[] = [];
  const kind = metaObjectKind(payload);

  if (kind === "leadgen" || parseLeadgenEvents(payload).length) {
    for (const ev of parseLeadgenEvents(payload)) {
      const live = await fetchMetaLead(ev.leadgenId);
      const fields = live
        ? fieldsFromLeadRecord(live, ev.leadgenId)
        : mockLeadFromPayload(payload, ev.leadgenId);
      if (!fields || !fields.phone) {
        await logInbound(query, "meta_ads", { ...payload, leadgen_id: ev.leadgenId, fetch: live ? "ok" : "mock-miss" }, null);
        continue;
      }
      const storeId = await storeIdForPincode(query, fields.pincode);
      const leadId = await upsertLead(query, {
        storeId,
        name: fields.name || "Meta lead",
        phone: fields.phone,
        channel: "meta_ads",
        source: fields.campaign || "meta_ads",
        pincode: fields.pincode,
        campaignLabel: fields.campaign || fields.adName,
        notes: `Lead Ads ${ev.leadgenId}${fields.formId ? ` form ${fields.formId}` : ""}`,
      });
      await logInbound(query, "meta_ads", { leadgen_id: ev.leadgenId, fields, live: Boolean(live) }, leadId);
      created.push(leadId);
    }
  }

  for (const msg of parseWhatsAppMessages(payload)) {
    if (!msg.phone) continue;
    const storeId = await defaultStoreId(query);
    const leadId = await upsertLead(query, {
      storeId, name: msg.name, phone: msg.phone, channel: "whatsapp", source: "whatsapp",
      notes: msg.text || "WhatsApp message",
    });
    await logInbound(query, "whatsapp", msg, leadId);
    created.push(leadId);
  }

  if (kind === "instagram" || parseInstagramMessages(payload).length) {
    for (const msg of parseInstagramMessages(payload)) {
      const storeId = await defaultStoreId(query);
      const leadId = await upsertLead(query, {
        storeId,
        name: msg.name,
        phone: msg.phone || msg.externalId.slice(0, 20),
        channel: "instagram",
        source: "instagram",
        notes: msg.text || `Instagram DM ${msg.externalId}`,
      });
      await logInbound(query, "instagram", msg, leadId);
      created.push(leadId);
    }
  }

  if (created.length === 0) await logInbound(query, kind, payload, null);
  return Response.json({ ok: true, lead_ids: created });
}
