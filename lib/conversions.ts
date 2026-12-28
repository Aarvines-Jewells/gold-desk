/** Offline conversion rows for Google Ads and Meta. Pure CSV builders plus an optional CAPI payload. */

import { createHash } from "node:crypto";

export type ConversionRow = {
  gclid: string;
  gbraid: string;
  wbraid: string;
  fbclid: string;
  phone: string;
  conversionName: string;
  conversionTime: string;
  conversionValue: number;
  currency: string;
  channel: string;
  ticketNumber: string;
};

export const GOOGLE_CONVERSION_HEAD = [
  "Google Click ID", "GBRAID", "WBRAID", "Conversion Name", "Conversion Time", "Conversion Value", "Conversion Currency",
] as const;

export const META_CONVERSION_HEAD = [
  "fbclid", "event_name", "event_time", "value", "currency", "phone", "channel", "ticket",
] as const;

const csvCell = (v: string | number) => {
  const s = String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const toConversionCsv = (head: readonly string[], rows: (string | number)[][]) =>
  "\uFEFF" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

export function googleConversionCsv(rows: ConversionRow[]): string {
  const google = rows.filter((r) => r.gclid || r.gbraid || r.wbraid);
  return toConversionCsv(GOOGLE_CONVERSION_HEAD, google.map((r) => [
    r.gclid, r.gbraid, r.wbraid, r.conversionName, r.conversionTime, r.conversionValue, r.currency || "INR",
  ]));
}

export function metaConversionCsv(rows: ConversionRow[]): string {
  const meta = rows.filter((r) => r.fbclid || r.channel === "meta_ads" || r.channel === "instagram" || r.channel === "meta");
  return toConversionCsv(META_CONVERSION_HEAD, meta.map((r) => [
    r.fbclid, r.conversionName, r.conversionTime, r.conversionValue, r.currency || "INR", r.phone, r.channel, r.ticketNumber,
  ]));
}

export const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");

export function hashPhoneForMeta(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const e164 = digits.length === 10 ? `91${digits}` : digits;
  return sha256Hex(e164);
}

export function metaCapiEvents(rows: ConversionRow[], eventTime = Math.floor(Date.now() / 1000)) {
  return rows.filter((r) => r.fbclid || r.phone).map((r) => ({
    event_name: "Purchase",
    event_time: eventTime,
    action_source: "physical_store",
    event_id: r.ticketNumber || `${r.phone}-${r.conversionTime}`,
    user_data: {
      ph: r.phone ? [hashPhoneForMeta(r.phone)] : [],
      ...(r.fbclid ? { fbc: `fb.1.${eventTime}.${r.fbclid}` } : {}),
    },
    custom_data: { currency: r.currency || "INR", value: r.conversionValue },
  }));
}

export function metaCapiConfigured(): boolean {
  return Boolean((process.env.META_PIXEL_ID ?? "").trim() && (process.env.META_CAPI_TOKEN ?? "").trim());
}

export async function pushMetaCapi(rows: ConversionRow[]): Promise<{ ok: boolean; status: string; sent: number; detail: string }> {
  if (!metaCapiConfigured()) return { ok: false, status: "skipped", sent: 0, detail: "META_PIXEL_ID or META_CAPI_TOKEN is not set" };
  const pixel = (process.env.META_PIXEL_ID ?? "").trim();
  const token = (process.env.META_CAPI_TOKEN ?? "").trim();
  const version = (process.env.META_GRAPH_VERSION ?? "").trim() || "v21.0";
  const events = metaCapiEvents(rows);
  if (events.length === 0) return { ok: true, status: "skipped", sent: 0, detail: "no Meta conversions to send" };
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${pixel}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: events, access_token: token }),
    });
    return { ok: res.ok, status: res.ok ? "sent" : "failed", sent: events.length, detail: String(res.status) };
  } catch (err) {
    return { ok: false, status: "failed", sent: 0, detail: err instanceof Error ? err.message : "request failed" };
  }
}

export type FunnelInput = {
  channel: string;
  leads: number;
  callsAnswered: number;
  visitsBooked: number;
  ticketsSigned: number;
  payout: number;
  margin: number;
  spend: number;
};

export type FunnelRow = FunnelInput & {
  cpl: number | null;
  cpa: number | null;
  conversion: number | null;
};

export function funnelRows(rows: FunnelInput[]): FunnelRow[] {
  return rows.map((r) => ({
    ...r,
    cpl: r.leads > 0 && r.spend > 0 ? Math.round(r.spend / r.leads) : null,
    cpa: r.ticketsSigned > 0 ? Math.round(r.spend / r.ticketsSigned) : null,
    conversion: r.leads > 0 ? Math.round((r.ticketsSigned / r.leads) * 1000) / 10 : null,
  }));
}
