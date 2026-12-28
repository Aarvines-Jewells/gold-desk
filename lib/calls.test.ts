import assert from "node:assert/strict";
import { test } from "node:test";
import { parseCallPayload } from "./calls.ts";

test("Exotel payload maps CallTo and missed status", () => {
  const parsed = parseCallPayload({
    CallSid: "exo-1", CallFrom: "09811112222", CallTo: "08041234567", Status: "no-answer", DialCallDuration: "0",
  });
  assert.equal(parsed.provider, "exotel");
  assert.equal(parsed.toNumber, "08041234567");
  assert.equal(parsed.fromNumber, "09811112222");
  assert.equal(parsed.outcome, "missed");
});

test("Plivo payload maps recording and answered duration", () => {
  const parsed = parseCallPayload({
    CallUUID: "plivo-1", From: "919811122222", To: "918041111111", CallStatus: "completed", Duration: "42",
    RecordUrl: "https://media.plivo.com/rec.mp3",
  });
  assert.equal(parsed.provider, "plivo");
  assert.equal(parsed.durationSec, 42);
  assert.equal(parsed.recordingUrl, "https://media.plivo.com/rec.mp3");
  assert.equal(parsed.outcome, "answered");
});

test("ElevenLabs post-call payload keeps transcript, summary and dialled number", () => {
  const parsed = parseCallPayload({
    type: "post_call_transcription",
    data: {
      conversation_id: "conv-9",
      transcript: [{ role: "agent", message: "Namaste" }, { role: "user", message: "Rate kya hai" }],
      metadata: { phone_call: { external_number: "+919811122222", agent_number: "08041230001" }, call_duration_secs: 95 },
      analysis: { transcript_summary: "Asked 22K rate and booked a store visit", call_outcome: "booked_visit" },
      recording_url: "https://example.test/rec.mp3",
    },
  });
  assert.equal(parsed.provider, "elevenlabs");
  assert.equal(parsed.aiHandled, true);
  assert.equal(parsed.toNumber, "08041230001");
  assert.match(parsed.transcript, /Namaste/);
  assert.equal(parsed.outcome, "booked_visit");
  assert.equal(parsed.recordingUrl, "https://example.test/rec.mp3");
});
