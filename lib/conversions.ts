import { createHash } from "node:crypto";

const cell = (v: string | number) => {
  const s = String(v);
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
};
const toCsv = (head: string[], rows: (string | number)[][]) =>
  "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";

export type ConversionRow = {
  gclid: string;
  gbraid: string;
  wbraid: string;
  fbclid: string;
  phone: string;
  signedAt: Date | string;
  value: number;
  ticket: string;
  channel: string;
};

const iso = (d: Date | string) => {
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().replace(/\.\d{3}Z$/, "Z");
};

export function googleConversionCsv(rows: ConversionRow[]): string {
  const usable = rows.filter((r) => r.gclid || r.gbraid || r.wbraid);
  return toCsv(
    ["Google Click ID", "GBRAID", "WBRAID", "Conversion Name", "Conversion Time", "Conversion Value", "Conversion Currency"],
    usable.map((r) => [r.gclid, r.gbraid, r.wbraid, "Gold purchase", iso(r.signedAt), r.value, "INR"]),
  );
}

export function metaConversionCsv(rows: ConversionRow[]): string {
  const usable = rows.filter((r) => r.fbclid || ["meta_ads", "instagram", "whatsapp", "meta"].includes(r.channel));
  return toCsv(
    ["fbclid", "event_name", "event_time", "value", "currency", "phone", "ticket"],
    usable.map((r) => [r.fbclid, "Purchase", iso(r.signedAt), r.value, "INR", r.phone, r.ticket]),
  );
}

export function hashMetaPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const e164 = digits.length === 10 ? "91" + digits : digits;
  return createHash("sha256").update(e164).digest("hex");
}

export function metaCapiEvents(rows: ConversionRow[]) {
  return rows
    .filter((r) => r.fbclid || ["meta_ads", "instagram", "whatsapp", "meta"].includes(r.channel))
    .map((r) => ({
      event_name: "Purchase",
      event_time: Math.floor(new Date(r.signedAt).getTime() / 1000),
      action_source: "physical_store",
      event_id: r.ticket,
      user_data: {
        ph: [hashMetaPhone(r.phone)],
        ...(r.fbclid ? { fbc: `fb.1.${Math.floor(new Date(r.signedAt).getTime() / 1000)}.${r.fbclid}` } : {}),
      },
      custom_data: { currency: "INR", value: r.value },
    }));
}

export async function pushMetaCapi(rows: ConversionRow[]): Promise<{ ok: boolean; status: number; sent: number; detail: string }> {
  const pixel = process.env.META_PIXEL_ID?.trim() ?? "";
  const token = process.env.META_CAPI_TOKEN?.trim() ?? "";
  const events = metaCapiEvents(rows);
  if (!pixel || !token) return { ok: false, status: 0, sent: 0, detail: "META_PIXEL_ID or META_CAPI_TOKEN is not configured" };
  const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(pixel)}/events?access_token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: events }),
  });
  return { ok: res.ok, status: res.status, sent: events.length, detail: `${res.status}` };
}
