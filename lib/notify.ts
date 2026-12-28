import "server-only";
import type { Query } from "./db";
import { sendWhatsAppCloud, whatsappCloudConfigured } from "./whatsapp-cloud";

type Outbound = { channel: "email" | "whatsapp"; to: string; subject?: string; body: string };

/**
 * Sends through a URL the owner sets, or writes a log line when it is not set.
 * The token stays in the header and is never written to the log or the database.
 */
export async function sendOutbound(q: Query, msg: Outbound) {
  const url = msg.channel === "email" ? process.env.OUTBOUND_EMAIL_URL : process.env.OUTBOUND_WHATSAPP_URL;
  const token = msg.channel === "email" ? process.env.OUTBOUND_EMAIL_TOKEN : process.env.OUTBOUND_WHATSAPP_TOKEN;
  const detail = `${msg.to}: ${(msg.subject ? msg.subject + " — " : "") + msg.body}`.slice(0, 400);
  if (msg.channel === "whatsapp" && whatsappCloudConfigured()) {
    try {
      const sent = await sendWhatsAppCloud(msg.to, msg.body);
      await q("insert into outbound_log (channel, status, detail) values ($1, $2, $3)", [
        msg.channel, sent.ok ? "sent" : "failed", `${sent.detail} ${detail}`.slice(0, 400),
      ]);
    } catch (err) {
      await q("insert into outbound_log (channel, status, detail) values ($1, 'failed', $2)", [
        msg.channel, `${err instanceof Error ? err.message : "request failed"} ${detail}`.slice(0, 400),
      ]);
    }
    return;
  }
  if (!url) {
    await q("insert into outbound_log (channel, status, detail) values ($1, 'skipped', $2)", [msg.channel, detail]);
    return;
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ to: msg.to, subject: msg.subject ?? "", text: msg.body }),
    });
    await q("insert into outbound_log (channel, status, detail) values ($1, $2, $3)", [
      msg.channel, res.ok ? "sent" : "failed", `${res.status} ${detail}`.slice(0, 400),
    ]);
  } catch (err) {
    await q("insert into outbound_log (channel, status, detail) values ($1, 'failed', $2)", [
      msg.channel, `${err instanceof Error ? err.message : "request failed"} ${detail}`.slice(0, 400),
    ]);
  }
}

export async function notifyInApp(q: Query, n: { userId: number | null; storeId: number | null; title: string; body: string; href?: string }) {
  await q("insert into notifications (user_id, store_id, title, body, href) values ($1,$2,$3,$4,$5)", [
    n.userId, n.storeId, n.title.slice(0, 120), n.body.slice(0, 500), n.href ?? null,
  ]);
}

/** Optional Zoho CRM webhook. Sends name, phone and source only. */
export async function pushLead(lead: { name: string; phone: string; source: string; store: string }) {
  const url = process.env.ZOHO_CRM_WEBHOOK_URL;
  if (!url) return;
  const token = process.env.ZOHO_CRM_TOKEN;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(lead),
    });
  } catch {
    // The lead is already saved in Gold Desk. A missed CRM push can be retried from the lead.
  }
}
