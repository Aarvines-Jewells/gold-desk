import { query } from "@/lib/db";
import { recordCall } from "@/lib/intake";
import { checkSharedSecret, readWebhookBody, requiredSecret, verifyElevenLabsSignature } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** Exotel, Plivo or ElevenLabs post-call webhook. CALL_WEBHOOK_SECRET is required. */
export async function POST(req: Request) {
  const auth = checkSharedSecret(req, "CALL_WEBHOOK_SECRET", ["x-call-webhook-secret", "x-webhook-secret"]);
  if (!auth.ok) return Response.json({ error: auth.error }, { status: auth.status });
  const { raw, body } = await readWebhookBody(req);
  const eleven = requiredSecret("ELEVENLABS_WEBHOOK_SECRET");
  if (eleven.ok) {
    const sig = req.headers.get("elevenlabs-signature") ?? req.headers.get("ElevenLabs-Signature");
    if (sig && !verifyElevenLabsSignature(raw, sig, eleven.secret)) {
      return Response.json({ error: "invalid signature" }, { status: 401 });
    }
  }
  const hint = String(body.provider ?? req.headers.get("x-call-provider") ?? "");
  const result = await recordCall(query, body, hint);
  return Response.json({
    ok: true,
    call_id: result.callId,
    lead_id: result.leadId,
    store_id: result.storeId,
    channel: result.channel,
    outcome: result.parsed.outcome,
  });
}
