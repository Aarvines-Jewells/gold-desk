/** Parse Exotel, Plivo and ElevenLabs post-call payloads into one call-log shape. */

import { digitsOnly, phoneTail } from "./channels.ts";

export type CallProvider = "exotel" | "plivo" | "elevenlabs";
export type CallOutcome = "answered" | "missed" | "booked_visit" | "transferred" | "spam";

export type ParsedCall = {
  provider: CallProvider;
  externalCallId: string;
  fromNumber: string;
  toNumber: string;
  direction: "inbound" | "outbound";
  status: string;
  durationSec: number | null;
  recordingUrl: string;
  transcript: string;
  summary: string;
  outcome: CallOutcome;
  aiHandled: boolean;
};

const str = (v: unknown) => (v == null ? "" : String(v)).trim();
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
};

function pick(body: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = body[k];
    if (v != null && String(v).trim()) return String(v).trim();
  }
  return "";
}

function nested(body: Record<string, unknown>, path: string[]): unknown {
  let cur: unknown = body;
  for (const p of path) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

export function detectProvider(body: Record<string, unknown>, hint = ""): CallProvider {
  const h = hint.toLowerCase();
  if (h.includes("plivo") || body.CallUUID || body.call_uuid) return "plivo";
  if (h.includes("eleven") || body.type === "post_call_transcription" || nested(body, ["data", "conversation_id"])) return "elevenlabs";
  if (h.includes("exo") || body.CallSid || body.CallFrom || body.CallTo) return "exotel";
  if (body.conversation_id || body.transcript) return "elevenlabs";
  return "exotel";
}

function outcomeFromStatus(status: string, duration: number | null, summary: string): CallOutcome {
  const s = `${status} ${summary}`.toLowerCase();
  if (s.includes("spam")) return "spam";
  if (s.includes("transfer")) return "transferred";
  if (s.includes("book") || s.includes("visit") || s.includes("appointment")) return "booked_visit";
  if (/(no[-_ ]?answer|missed|busy|failed|cancel|unanswered)/.test(s)) return "missed";
  if (duration === 0) return "missed";
  return "answered";
}

function flattenTranscript(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 20000);
  if (Array.isArray(value)) {
    return value.map((turn) => {
      if (typeof turn === "string") return turn;
      if (turn && typeof turn === "object") {
        const t = turn as Record<string, unknown>;
        const role = str(t.role ?? t.speaker);
        const msg = str(t.message ?? t.text ?? t.content);
        return role ? `${role}: ${msg}` : msg;
      }
      return "";
    }).filter(Boolean).join("\n").slice(0, 20000);
  }
  return "";
}

export function parseCallPayload(body: Record<string, unknown>, providerHint = ""): ParsedCall {
  const provider = detectProvider(body, providerHint);
  if (provider === "elevenlabs") {
    const data = (body.data && typeof body.data === "object" ? body.data : body) as Record<string, unknown>;
    const meta = (data.metadata && typeof data.metadata === "object" ? data.metadata : {}) as Record<string, unknown>;
    const phone = (meta.phone_call && typeof meta.phone_call === "object" ? meta.phone_call : meta) as Record<string, unknown>;
    const analysis = (data.analysis && typeof data.analysis === "object" ? data.analysis : {}) as Record<string, unknown>;
    const transcript = flattenTranscript(data.transcript ?? body.transcript);
    const summary = str(analysis.transcript_summary ?? analysis.summary ?? data.summary ?? body.summary);
    const duration = num(data.call_duration_secs ?? meta.call_duration_secs ?? body.duration_sec ?? body.duration);
    const status = str(data.status ?? analysis.call_successful ?? body.status ?? "done");
    const outcomeHint = str(analysis.call_outcome ?? data.outcome ?? body.outcome);
    return {
      provider,
      externalCallId: str(data.conversation_id ?? body.conversation_id ?? data.id),
      fromNumber: str(phone.external_number ?? phone.from ?? data.from_number ?? body.from ?? body.From),
      toNumber: str(phone.agent_number ?? phone.to ?? data.to_number ?? body.to ?? body.To ?? body.called_number),
      direction: str(phone.direction ?? data.direction).toLowerCase().includes("out") ? "outbound" : "inbound",
      status,
      durationSec: duration,
      recordingUrl: str(data.recording_url ?? meta.recording_url ?? body.recording_url),
      transcript,
      summary,
      outcome: outcomeFromStatus(`${status} ${outcomeHint}`, duration, summary),
      aiHandled: true,
    };
  }
  if (provider === "plivo") {
    const status = pick(body, ["CallStatus", "Status", "status", "DialStatus"]);
    const duration = num(body.Duration ?? body.BillDuration ?? body.duration);
    return {
      provider,
      externalCallId: pick(body, ["CallUUID", "call_uuid", "RequestUUID"]),
      fromNumber: pick(body, ["From", "from", "Caller"]),
      toNumber: pick(body, ["To", "to", "called_number", "CallTo"]),
      direction: pick(body, ["Direction", "direction"]).toLowerCase().includes("out") ? "outbound" : "inbound",
      status,
      durationSec: duration,
      recordingUrl: pick(body, ["RecordUrl", "RecordingUrl", "recording_url", "RecordFile"]),
      transcript: pick(body, ["transcript", "Transcript"]),
      summary: pick(body, ["summary", "Summary"]),
      outcome: outcomeFromStatus(status, duration, ""),
      aiHandled: Boolean(body.ai_handled),
    };
  }
  const status = pick(body, ["Status", "DialCallStatus", "CallStatus", "status"]);
  const duration = num(body.DialCallDuration ?? body.Duration ?? body.ConversationDuration ?? body.duration);
  return {
    provider: "exotel",
    externalCallId: pick(body, ["CallSid", "CallSidSid", "Sid", "call_sid"]),
    fromNumber: pick(body, ["CallFrom", "From", "from", "Caller"]),
    toNumber: pick(body, ["CallTo", "To", "to", "DialWhomNumber", "called_number"]),
    direction: pick(body, ["Direction", "direction"]).toLowerCase().includes("out") ? "outbound" : "inbound",
    status,
    durationSec: duration,
    recordingUrl: pick(body, ["RecordingUrl", "recording_url", "RecordingUrlHttps"]),
    transcript: pick(body, ["transcript", "Transcript"]),
    summary: pick(body, ["summary", "Summary"]),
    outcome: outcomeFromStatus(status, duration, ""),
    aiHandled: Boolean(body.ai_handled) || str(body.provider).includes("eleven"),
  };
}

export function callerLeadPhone(fromNumber: string): string {
  const tail = phoneTail(fromNumber);
  return tail.length >= 10 ? tail : digitsOnly(fromNumber);
}
