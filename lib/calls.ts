import { parseCallPayload, type ParsedCall } from "./call-payload.ts";
import { captureLead, logInbound, resolveStoreId } from "./lead-capture.ts";
import type { Query } from "./query.ts";
import { mobile } from "./rules.ts";

export async function recordCall(q: Query, body: Record<string, unknown>): Promise<{
  callId: number; leadId: number | null; storeId: number | null; channel: string | null; parsed: ParsedCall;
}> {
  const parsed = parseCallPayload(body);
  const resolved = await resolveStoreId(q, { dialled: parsed.toNumber });
  const channel = resolved.channel ?? "direct_call";
  let leadId: number | null = null;
  const caller = mobile(parsed.fromNumber);
  if (caller) {
    const lead = await captureLead(q, {
      name: parsed.name || "Caller",
      phone: caller,
      channel,
      source: resolved.campaign || channel,
      storeId: resolved.storeId,
      dialled: parsed.toNumber,
      notes: parsed.summary || `Inbound ${parsed.provider} call`,
    });
    if (!("error" in lead)) {
      leadId = lead.leadId;
      if (parsed.outcome === "booked_visit") {
        await q("update leads set status = case when status in ('won','lost') then status else 'booked' end where id = $1", [leadId]);
      } else if (parsed.outcome === "answered" || parsed.outcome === "transferred") {
        await q("update leads set status = case when status = 'new' then 'contacted' else status end where id = $1", [leadId]);
      }
    }
  }

  const [row] = await q<{ id: number }>(
    `insert into call_logs (
        lead_id, store_id, provider, external_call_id, from_number, to_number, direction, status,
        duration_sec, recording_url, transcript, summary, outcome, ai_handled, raw_payload
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::text::jsonb)
      on conflict (provider, external_call_id) do update set
        lead_id = coalesce(excluded.lead_id, call_logs.lead_id),
        store_id = coalesce(excluded.store_id, call_logs.store_id),
        from_number = case when excluded.from_number = '' then call_logs.from_number else excluded.from_number end,
        to_number = case when excluded.to_number = '' then call_logs.to_number else excluded.to_number end,
        status = case when excluded.status = '' then call_logs.status else excluded.status end,
        duration_sec = coalesce(excluded.duration_sec, call_logs.duration_sec),
        recording_url = case when excluded.recording_url = '' then call_logs.recording_url else excluded.recording_url end,
        transcript = case when excluded.transcript = '' then call_logs.transcript else excluded.transcript end,
        summary = case when excluded.summary = '' then call_logs.summary else excluded.summary end,
        outcome = case when excluded.outcome = '' then call_logs.outcome else excluded.outcome end,
        ai_handled = call_logs.ai_handled or excluded.ai_handled,
        raw_payload = excluded.raw_payload
      returning id`,
    [leadId, resolved.storeId, parsed.provider, parsed.externalCallId, parsed.fromNumber, parsed.toNumber,
      parsed.direction, parsed.status, parsed.durationSec, parsed.recordingUrl, parsed.transcript, parsed.summary,
      parsed.outcome, parsed.aiHandled, JSON.stringify(body)],
  );
  await logInbound(q, parsed.provider, body, leadId);
  return { callId: row.id, leadId, storeId: resolved.storeId, channel, parsed };
}
