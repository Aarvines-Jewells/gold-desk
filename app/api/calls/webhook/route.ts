import { recordCall } from "@/lib/calls";
import { query } from "@/lib/db";
import { readRequestBody } from "@/lib/request-body";
import { authResponse, requireSharedSecret, verifyElevenLabsSignature } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** Exotel, Plivo or ElevenLabs post-call webhook. */
export async function POST(req: Request) {
  const { raw, body } = await readRequestBody(req);
  const eleven = verifyElevenLabsSignature(raw, req.headers.get("elevenlabs-signature") ?? req.headers.get("x-elevenlabs-signature"));
  if (!eleven) {
    const auth = requireSharedSecret(req, "CALL_WEBHOOK_SECRET");
    if (!auth.ok) return authResponse(auth);
  }
  const result = await recordCall(query, body);
  return Response.json({
    ok: true,
    call_id: result.callId,
    lead_id: result.leadId,
    store_id: result.storeId,
    channel: result.channel,
    outcome: result.parsed.outcome,
  });
}
