/** Meta WhatsApp Cloud API payloads. Official text and template shapes. */

export function whatsappDestination(to: string): string {
  const digits = to.replace(/\D/g, "");
  if (digits.length === 10) return "91" + digits;
  return digits;
}

export function whatsappCloudPayload(
  to: string,
  text: string,
  template?: { name: string; lang?: string },
): Record<string, unknown> {
  const dest = whatsappDestination(to);
  if (template?.name) {
    return {
      messaging_product: "whatsapp",
      to: dest,
      type: "template",
      template: {
        name: template.name,
        language: { code: template.lang || "en" },
        components: [{ type: "body", parameters: [{ type: "text", text: text.slice(0, 1024) }] }],
      },
    };
  }
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: dest,
    type: "text",
    text: { preview_url: false, body: text.slice(0, 4096) },
  };
}

export function whatsappCloudConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() && process.env.WHATSAPP_ACCESS_TOKEN?.trim());
}

export async function sendWhatsAppCloud(to: string, text: string): Promise<{ ok: boolean; status: number; detail: string }> {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "";
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim() ?? "";
  if (!phoneId || !token) return { ok: false, status: 0, detail: "WhatsApp Cloud API is not configured" };
  const template = process.env.WHATSAPP_TEMPLATE_NAME?.trim();
  const payload = whatsappCloudPayload(to, text, template ? { name: template, lang: process.env.WHATSAPP_TEMPLATE_LANG } : undefined);
  const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const detail = `${res.status} ${to}`.slice(0, 200);
  return { ok: res.ok, status: res.status, detail };
}
