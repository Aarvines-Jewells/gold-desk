/** Meta Lead Ads, WhatsApp Cloud and Instagram messaging webhook parsing. */

import { mapChannel, phoneTail, type LeadChannel } from "./channels.ts";
import { mobile } from "./rules.ts";

const env = (k: string) => (process.env[k] ?? "").trim();

export type MetaLeadFields = {
  name: string;
  phone: string;
  pincode: string;
  campaign: string;
  adName: string;
  formId: string;
  leadgenId: string;
};

export type InboundMessage = {
  channel: LeadChannel;
  name: string;
  phone: string;
  text: string;
  externalId: string;
};

const str = (v: unknown) => (v == null ? "" : String(v)).trim();

export function parseLeadgenEvents(payload: Record<string, unknown>): { leadgenId: string; pageId: string; formId: string; adId: string }[] {
  const out: { leadgenId: string; pageId: string; formId: string; adId: string }[] = [];
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const changes = Array.isArray((entry as Record<string, unknown>).changes) ? (entry as Record<string, unknown>).changes as unknown[] : [];
    for (const change of changes) {
      if (!change || typeof change !== "object") continue;
      const c = change as Record<string, unknown>;
      if (str(c.field) !== "leadgen") continue;
      const value = (c.value && typeof c.value === "object" ? c.value : {}) as Record<string, unknown>;
      const leadgenId = str(value.leadgen_id ?? value.lead_id);
      if (!leadgenId) continue;
      out.push({
        leadgenId,
        pageId: str(value.page_id ?? (entry as Record<string, unknown>).id),
        formId: str(value.form_id),
        adId: str(value.ad_id),
      });
    }
  }
  return out;
}

export function fieldsFromLeadRecord(record: Record<string, unknown>, leadgenId: string): MetaLeadFields {
  const fieldData = Array.isArray(record.field_data) ? record.field_data as Record<string, unknown>[] : [];
  const bag: Record<string, string> = {};
  for (const f of fieldData) {
    const name = str(f.name).toLowerCase();
    const values = Array.isArray(f.values) ? f.values.map((v) => str(v)).filter(Boolean) : [str(f.value)];
    if (name) bag[name] = values[0] ?? "";
  }
  const phoneRaw = bag.phone_number ?? bag.phone ?? bag.mobile ?? str(record.phone);
  return {
    name: (bag.full_name || bag.name || `${bag.first_name ?? ""} ${bag.last_name ?? ""}`.trim() || str(record.name) || "Meta lead").slice(0, 80),
    phone: mobile(phoneRaw) ?? phoneTail(phoneRaw),
    pincode: (bag.post_code ?? bag.pincode ?? bag.zip_code ?? bag.zip ?? "").replace(/\D/g, "").slice(0, 6),
    campaign: str(record.campaign_name ?? record.campaign_id ?? bag.campaign),
    adName: str(record.ad_name ?? record.ad_id),
    formId: str(record.form_id),
    leadgenId,
  };
}

/** Test-mode fallback: webhook body may already carry the lead fields. */
export function mockLeadFromPayload(payload: Record<string, unknown>, leadgenId: string): MetaLeadFields | null {
  const embedded = (payload._test_lead ?? payload.lead ?? payload.field_data) as unknown;
  if (embedded && typeof embedded === "object" && !Array.isArray(embedded)) {
    return fieldsFromLeadRecord(embedded as Record<string, unknown>, leadgenId);
  }
  if (Array.isArray(embedded)) {
    return fieldsFromLeadRecord({ field_data: embedded, ...payload }, leadgenId);
  }
  const phone = str(payload.phone ?? payload.phone_number);
  if (!phone && !payload.name) return null;
  return fieldsFromLeadRecord(payload, leadgenId);
}

export async function fetchMetaLead(leadgenId: string): Promise<Record<string, unknown> | null> {
  const token = env("META_PAGE_ACCESS_TOKEN");
  if (!token) return null;
  const version = env("META_GRAPH_VERSION") || "v21.0";
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(leadgenId)}?access_token=${encodeURIComponent(token)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    return await res.json() as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function parseWhatsAppMessages(payload: Record<string, unknown>): InboundMessage[] {
  const out: InboundMessage[] = [];
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const changes = Array.isArray((entry as Record<string, unknown>).changes) ? (entry as Record<string, unknown>).changes as unknown[] : [];
    for (const change of changes) {
      if (!change || typeof change !== "object") continue;
      const value = ((change as Record<string, unknown>).value && typeof (change as Record<string, unknown>).value === "object"
        ? (change as Record<string, unknown>).value : {}) as Record<string, unknown>;
      const contacts = Array.isArray(value.contacts) ? value.contacts as Record<string, unknown>[] : [];
      const messages = Array.isArray(value.messages) ? value.messages as Record<string, unknown>[] : [];
      for (const msg of messages) {
        const from = str(msg.from);
        const contact = contacts.find((c) => str(c.wa_id) === from) ?? contacts[0];
        const profile = (contact?.profile && typeof contact.profile === "object" ? contact.profile : {}) as Record<string, unknown>;
        const textObj = (msg.text && typeof msg.text === "object" ? msg.text : {}) as Record<string, unknown>;
        out.push({
          channel: "whatsapp",
          name: str(profile.name) || "WhatsApp lead",
          phone: mobile(from) ?? phoneTail(from),
          text: str(textObj.body ?? msg.caption).slice(0, 500),
          externalId: str(msg.id),
        });
      }
    }
  }
  return out;
}

export function parseInstagramMessages(payload: Record<string, unknown>): InboundMessage[] {
  const out: InboundMessage[] = [];
  const object = str(payload.object);
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const messaging = Array.isArray((entry as Record<string, unknown>).messaging)
      ? (entry as Record<string, unknown>).messaging as Record<string, unknown>[] : [];
    for (const ev of messaging) {
      const sender = (ev.sender && typeof ev.sender === "object" ? ev.sender : {}) as Record<string, unknown>;
      const message = (ev.message && typeof ev.message === "object" ? ev.message : {}) as Record<string, unknown>;
      if (!message || message.is_echo) continue;
      const senderId = str(sender.id);
      if (!senderId) continue;
      out.push({
        channel: object === "instagram" || object === "page" ? "instagram" : mapChannel(object, "instagram"),
        name: "Instagram lead",
        phone: "",
        text: str(message.text).slice(0, 500),
        externalId: str(message.mid ?? senderId),
      });
    }
  }
  return out;
}

export function metaObjectKind(payload: Record<string, unknown>): "leadgen" | "whatsapp" | "instagram" | "unknown" {
  if (parseLeadgenEvents(payload).length) return "leadgen";
  if (str(payload.object) === "whatsapp_business_account" || parseWhatsAppMessages(payload).length) return "whatsapp";
  if (str(payload.object) === "instagram" || parseInstagramMessages(payload).length) return "instagram";
  if (str(payload.object) === "page") return parseLeadgenEvents(payload).length ? "leadgen" : "instagram";
  return "unknown";
}
