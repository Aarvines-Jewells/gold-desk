import { query } from "@/lib/db";
import { handleMetaWebhook } from "@/lib/meta";
import { authResponse, metaHubChallenge, verifyMetaSignature } from "@/lib/webhook-auth";

export const dynamic = "force-dynamic";

/** Meta hub.challenge handshake for Lead Ads, WhatsApp Cloud API and Instagram. */
export async function GET(req: Request) {
  const result = metaHubChallenge(new URL(req.url));
  if (!result.ok) return authResponse(result);
  return new Response(result.challenge, { status: 200, headers: { "content-type": "text/plain" } });
}

export async function POST(req: Request) {
  const raw = await req.text();
  const auth = verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"));
  if (!auth.ok) return authResponse(auth);
  let body: Record<string, unknown> = {};
  try { body = raw ? JSON.parse(raw) as Record<string, unknown> : {}; } catch { body = {}; }
  const result = await handleMetaWebhook(query, body);
  return Response.json({ ok: true, lead_ids: result.leads, skipped: result.skipped });
}
