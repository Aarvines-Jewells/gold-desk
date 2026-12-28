import { str } from "./request-body.ts";

export type CallProvider = "exotel" | "plivo" | "elevenlabs";
export type CallOutcome = "" | "answered" | "missed" | "booked_visit" | "transferred" | "spam";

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
  name: string;
};

const asRecord = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};

function transcriptText(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value.slice(0, 20000);
  if (Array.isArray(value)) {
    return value.map((turn) => {
      if (typeof turn === "string") return turn;
      const row = asRecord(turn);
      const role = String(row.role ?? row.speaker ?? "");
      const text = String(row.message ?? row.text ?? row.content ?? "");
      return role ? `${role}: ${text}` : text;
    }).filter(Boolean).join("\n").slice(0, 20000);
  }
  return "";
}

function outcomeOf(status: string, hinted: string, duration: number | null): CallOutcome {
  const s = `${hinted} ${status}`.toLowerCase();
  if (s.includes("spam")) return "spam";
  if (s.includes("transfer")) return "transferred";
  if (s.includes("book")) return "booked_visit";
  if (/(no[-_ ]?answer|missed|busy|failed|cancel)/.test(s)) return "missed";
  if (/(answer|completed|done|success)/.test(s) || (duration !== null && duration > 0)) return "answered";
  if (duration === 0) return "missed";
  return "";
}

function detectProvider(body: Record<string, unknown>): CallProvider {
  const hinted = String(body.provider ?? body.Provider ?? "").toLowerCase();
  if (hinted === "exotel" || hinted === "plivo" || hinted === "elevenlabs") return hinted;
  if (body.CallSid || body.CallFrom || body.CallTo || body.DialCallDuration) return "exotel";
  if (body.CallUUID || body.From && body.To && (body.Event || body.CallStatus)) return "plivo";
  if (body.type || body.data || body.conversation_id || body.agent_id) return "elevenlabs";
  return "exotel";
}

/** Normalise Exotel, Plivo and ElevenLabs post-call payloads into one call log. */
export function parseCallPayload(body: Record<string, unknown>): ParsedCall {
  const data = asRecord(body.data);
  const meta = asRecord(data.metadata);
  const phoneCall = asRecord(meta.phone_call ?? data.phone_call);
  const analysis = asRecord(data.analysis ?? body.analysis);
  const provider = detectProvider(body);
  const externalCallId = str(body, ["external_call_id", "CallSid", "CallUUID", "call_uuid", "conversation_id", "ConversationId"], 80)
    || str(data, ["conversation_id", "id"], 80)
    || `call-${Date.now()}`;
  const fromNumber = str(body, ["from_number", "From", "CallFrom", "from", "caller", "Caller"], 30)
    || str(phoneCall, ["external_number", "from"], 30);
  const toNumber = str(body, ["to_number", "To", "CallTo", "to", "called_number", "Called", "DialWhomNumber"], 30)
    || str(phoneCall, ["agent_number", "to"], 30);
  const directionRaw = (str(body, ["direction", "Direction", "CallType"], 20) || "inbound").toLowerCase();
  const durationRaw = str(body, ["duration_sec", "CallDuration", "Duration", "DialCallDuration", "duration"], 12)
    || String(data.duration_sec ?? data.call_duration_secs ?? "");
  const durationSec = durationRaw && Number.isFinite(Number(durationRaw)) ? Math.max(0, Math.round(Number(durationRaw))) : null;
  const recordingUrl = str(body, ["recording_url", "RecordingUrl", "RecordingURL", "recording"], 500)
    || str(data, ["recording_url", "audio_url"], 500);
  const transcript = transcriptText(body.transcript ?? data.transcript ?? body.Transcript);
  const summary = str(body, ["summary", "Summary"], 2000)
    || str(analysis, ["transcript_summary", "summary"], 2000);
  const status = str(body, ["status", "CallStatus", "Status", "DialCallStatus"], 40)
    || str(data, ["status"], 40);
  const hinted = str(body, ["outcome", "Outcome"], 40) || str(analysis, ["call_successful", "outcome"], 40);
  const name = str(body, ["name", "CallerName"], 80);
  return {
    provider,
    externalCallId,
    fromNumber,
    toNumber,
    direction: directionRaw.includes("out") ? "outbound" : "inbound",
    status,
    durationSec,
    recordingUrl,
    transcript,
    summary,
    outcome: outcomeOf(status, hinted, durationSec),
    aiHandled: provider === "elevenlabs" || body.ai_handled === true || body.ai_handled === "true",
    name,
  };
}
