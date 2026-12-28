import { mapChannel, readClickIds } from "./channels.ts";
import { logLeadMessage } from "./followup-data.ts";
import { captureLead, logInbound } from "./lead-capture.ts";
import type { Query } from "./query.ts";
import { mobile } from "./rules.ts";

export type MetaLeadFields = {
  name: string;
  phone: string;
  pincode: string;
  campaign: string;
  adName: string;
  raw: unknown;
};

const fieldValue = (fields: unknown, names: string[]): string => {
  if (!Array.isArray(fields)) return "";
  for (const row of fields) {
    if (!row || typeof row !== "object") continue;
    const name = String((row as { name?: string }).name ?? "").toLowerCase();
    const values = (row as { values?: unknown }).values;
    const value = Array.isArray(values) ? String(values[0] ?? "") : String((row as { value?: string }).value ?? "");
    if (names.includes(name) && value) return value;
  }
  return "";
};

export function fieldsFromLeadPayload(payload: Record<string, unknown>): MetaLeadFields {
  const fieldData = payload.field_data ?? payload.fields;
  const name = fieldValue(fieldData, ["full_name", "name", "full name"])
    || String(payload.full_name ?? payload.name ?? "Meta lead");
  const phone = fieldValue(fieldData, ["phone_number", "phone", "mobile", "mobile_number"])
    || String(payload.phone_number ?? payload.phone ?? payload.mobile ?? "");
  const pincode = fieldValue(fieldData, ["pincode", "pin_code", "zip", "post_code", "postal_code"])
    || String(payload.pincode ?? payload.zip ?? "");
  return {
    name: name.slice(0, 80),
    phone,
    pincode: pincode.replace(/\D/g, "").slice(0, 6),
    campaign: String(payload.campaign_name ?? payload.campaign ?? "").slice(0, 80),
    adName: String(payload.ad_name ?? payload.ad ?? "").slice(0, 80),
    raw: payload,
  };
}

/** Fetch a Lead Ads record. When the page token is missing, use fields already on the webhook (test mode). */
export async function fetchMetaLead(leadgenId: string, fallback?: Record<string, unknown>): Promise<MetaLeadFields | null> {
  const token = process.env.META_PAGE_ACCESS_TOKEN?.trim() ?? "";
  if (!token) {
    if (fallback && (fallback.field_data || fallback.phone || fallback.phone_number || fallback.mobile)) {
      return fieldsFromLeadPayload({ ...fallback, leadgen_id: leadgenId });
    }
    if (process.env.META_LEAD_TEST_PHONE) {
      return {
        name: "Meta test lead",
        phone: process.env.META_LEAD_TEST_PHONE,
        pincode: "",
        campaign: "test",
        adName: "",
        raw: { leadgen_id: leadgenId, mock: true },
      };
    }
    return null;
  }
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(leadgenId)}?fields=created_time,ad_id,ad_name,adset_name,campaign_name,form_id,field_data&access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url);
  if (!res.ok) return fallback ? fieldsFromLeadPayload(fallback) : null;
  const json = await res.json() as Record<string, unknown>;
  return fieldsFromLeadPayload(json);
}

type Change = { field?: string; value?: Record<string, unknown> };

function entries(body: Record<string, unknown>): { id?: string; changes?: Change[]; messaging?: Record<string, unknown>[] }[] {
  return Array.isArray(body.entry) ? body.entry as { id?: string; changes?: Change[]; messaging?: Record<string, unknown>[] }[] : [];
}

export async function handleMetaWebhook(q: Query, body: Record<string, unknown>): Promise<{ leads: number[]; skipped: string[] }> {
  const leads: number[] = [];
  const skipped: string[] = [];
  const objectType = String(body.object ?? "");

  for (const entry of entries(body)) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      if (change.field === "leadgen" || value.leadgen_id) {
        const leadgenId = String(value.leadgen_id ?? "");
        const fetched = leadgenId ? await fetchMetaLead(leadgenId, value) : fieldsFromLeadPayload(value);
        if (!fetched || !mobile(fetched.phone)) {
          skipped.push(leadgenId || "leadgen");
          await logInbound(q, "meta_ads", { entry, change, fetched }, null);
          continue;
        }
        const saved = await captureLead(q, {
          name: fetched.name,
          phone: fetched.phone,
          channel: "meta_ads",
          source: fetched.campaign || fetched.adName || "meta_ads",
          pincode: fetched.pincode,
          clicks: readClickIds(value),
          notes: `Meta Lead Ad ${leadgenId}`.trim(),
        });
        if ("error" in saved) {
          skipped.push(leadgenId);
          await logInbound(q, "meta_ads", { entry, change, fetched }, null);
        } else {
          leads.push(saved.leadId);
          await logInbound(q, "meta_ads", { entry, change, fetched }, saved.leadId);
        }
      }

      const messages = Array.isArray(value.messages) ? value.messages as Record<string, unknown>[] : [];
      const contacts = Array.isArray(value.contacts) ? value.contacts as Record<string, unknown>[] : [];
      for (const msg of messages) {
        const from = String(msg.from ?? "");
        const text = String((msg.text as { body?: string } | undefined)?.body ?? msg.text ?? "");
        const contact = contacts.find((c) => String(c.wa_id ?? "") === from) ?? contacts[0];
        const profile = contact && typeof contact.profile === "object" ? contact.profile as { name?: string } : {};
        const phone = mobile(from);
        if (!phone) {
          skipped.push(from || "whatsapp");
          continue;
        }
        const saved = await captureLead(q, {
          name: profile.name || "WhatsApp lead",
          phone,
          channel: "whatsapp",
          source: "whatsapp",
          notes: text.slice(0, 300),
        });
        if (!("error" in saved)) {
          leads.push(saved.leadId);
          await logInbound(q, "whatsapp", { objectType, msg, value }, saved.leadId);
          await logLeadMessage(q, {
            leadId: saved.leadId, storeId: saved.storeId, direction: "inbound", channel: "whatsapp",
            body: text, externalId: String(msg.id ?? ""),
          });
        }
      }
    }

    for (const event of entry.messaging ?? []) {
      const sender = event.sender && typeof event.sender === "object" ? String((event.sender as { id?: string }).id ?? "") : "";
      const message = event.message && typeof event.message === "object" ? event.message as { text?: string } : {};
      if (!sender) continue;
      const saved = await captureLead(q, {
        name: "Instagram lead",
        phone: `ig:${sender}`.slice(0, 40),
        channel: mapChannel(objectType === "whatsapp_business_account" ? "whatsapp" : "instagram", "instagram"),
        source: "instagram",
        notes: String(message.text ?? "").slice(0, 300),
      });
      if (!("error" in saved)) {
        leads.push(saved.leadId);
        await logInbound(q, "instagram", event, saved.leadId);
        await logLeadMessage(q, {
          leadId: saved.leadId, storeId: saved.storeId, direction: "inbound", channel: "instagram",
          body: String(message.text ?? ""), externalId: sender,
        });
      }
    }
  }

  return { leads, skipped };
}
