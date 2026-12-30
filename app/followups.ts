"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { LEADS_DESK, requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { refreshFollowupQueue, logLeadMessage } from "@/lib/followup-data";
import { sendOutbound } from "@/lib/notify";
import { audit, fail } from "@/lib/server";

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);

export async function saveFollowupRule(form: FormData) {
  const user = await requireUser(["owner", "area_manager"]);
  const kind = text(form, "kind", 40);
  await query(
    `update followup_rules set enabled = $2, delay_hours = $3, template = $4, updated_at = now() where kind = $1`,
    [kind, form.get("enabled") === "on", Math.max(0, Number(form.get("delay_hours") ?? 0)), text(form, "template", 400)],
  );
  await audit(user.id, "Follow-up rule saved", kind);
  revalidatePath("/app/followups");
  redirect("/app/followups?saved=1");
}

export async function sendFollowup(form: FormData) {
  const user = await requireUser(LEADS_DESK);
  const path = "/app/followups";
  const id = Number(form.get("id"));
  const [row] = await query<{ id: number; status: string; phone: string; body: string; lead_id: number | null; store_id: number | null }>(
    "select id, status, phone, body, lead_id, store_id from followup_queue where id = $1", [id],
  );
  if (!row || row.status !== "queued") fail(path, "That follow-up is no longer queued.");
  await sendOutbound(query, { channel: "whatsapp", to: row.phone, body: row.body });
  if (row.lead_id) {
    await logLeadMessage(query, {
      leadId: row.lead_id, storeId: row.store_id, direction: "outbound", channel: "whatsapp",
      body: row.body, userId: user.id,
    });
  }
  await query("update followup_queue set status = 'sent', sent_at = now() where id = $1", [id]);
  await audit(user.id, "Follow-up sent", String(id));
  revalidatePath(path);
  redirect(`${path}?saved=1`);
}

export async function dismissFollowup(form: FormData) {
  const user = await requireUser(LEADS_DESK);
  const id = Number(form.get("id"));
  await query("update followup_queue set status = 'dismissed', dismissed_at = now() where id = $1 and status = 'queued'", [id]);
  await audit(user.id, "Follow-up dismissed", String(id));
  revalidatePath("/app/followups");
  redirect("/app/followups?saved=1");
}

export async function refreshFollowups() {
  await requireUser(LEADS_DESK);
  await refreshFollowupQueue(query);
  revalidatePath("/app/followups");
  redirect("/app/followups?saved=1");
}

export async function replyToLead(form: FormData) {
  const user = await requireUser(LEADS_DESK);
  const leadId = Number(form.get("lead_id"));
  const body = text(form, "body", 1000);
  const path = "/app/leads";
  if (!body) fail(path, "Write a reply.");
  const [lead] = await query<{ id: number; phone: string; store_id: number }>(
    "select id, phone, store_id from leads where id = $1", [leadId],
  );
  if (!lead) fail(path, "That enquiry was not found.");
  await sendOutbound(query, { channel: "whatsapp", to: lead.phone, body });
  await logLeadMessage(query, {
    leadId: lead.id, storeId: lead.store_id, direction: "outbound", channel: "whatsapp", body, userId: user.id,
  });
  await audit(user.id, "Lead reply sent", String(lead.id));
  revalidatePath(path);
  redirect(`${path}?saved=1`);
}
