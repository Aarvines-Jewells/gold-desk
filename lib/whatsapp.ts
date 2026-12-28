/** Meta WhatsApp Cloud API payloads. Test mode when the phone number id or token is missing. */

const env = (k: string) => (process.env[k] ?? "").trim();

export function whatsappCloudConfigured(): boolean {
  return Boolean(env("WHATSAPP_PHONE_NUMBER_ID") && env("WHATSAPP_ACCESS_TOKEN"));
}

export function whatsappGraphUrl(phoneNumberId = env("WHATSAPP_PHONE_NUMBER_ID")): string {
  const version = env("META_GRAPH_VERSION") || "v21.0";
  return `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;
}

/** Official Cloud API text body. Template is used when WHATSAPP_TEMPLATE_NAME is set. */
export function whatsappCloudPayload(to: string, text: string): Record<string, unknown> {
  const dest = to.replace(/\D/g, "");
  const template = env("WHATSAPP_TEMPLATE_NAME");
  if (template) {
    return {
      messaging_product: "whatsapp",
      to: dest,
      type: "template",
      template: {
        name: template,
        language: { code: env("WHATSAPP_TEMPLATE_LANG") || "en" },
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

export async function sendWhatsAppCloud(to: string, text: string): Promise<{ ok: boolean; status: string; detail: string }> {
  if (!whatsappCloudConfigured()) return { ok: false, status: "skipped", detail: "WhatsApp Cloud API is not configured" };
  try {
    const res = await fetch(whatsappGraphUrl(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env("WHATSAPP_ACCESS_TOKEN")}`,
      },
      body: JSON.stringify(whatsappCloudPayload(to, text)),
    });
    const detail = `${res.status} ${to}`.slice(0, 400);
    return { ok: res.ok, status: res.ok ? "sent" : "failed", detail };
  } catch (err) {
    return { ok: false, status: "failed", detail: `${err instanceof Error ? err.message : "request failed"} ${to}`.slice(0, 400) };
  }
}
