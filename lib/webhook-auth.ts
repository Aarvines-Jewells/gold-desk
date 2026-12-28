import { createHmac, timingSafeEqual } from "node:crypto";

const env = (k: string) => (process.env[k] ?? "").trim();

export function requiredSecret(name: string): { ok: true; secret: string } | { ok: false; status: 503; error: string } {
  const secret = env(name);
  if (!secret) return { ok: false, status: 503, error: `${name} is not configured` };
  return { ok: true, secret };
}

export function bearerMatches(header: string | null, secret: string): boolean {
  if (!header) return false;
  const got = header.startsWith("Bearer ") ? header.slice(7) : header;
  return safeEqual(got, secret);
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Shared-secret check used by lead, call and AI booking webhooks. Empty secret is never accepted. */
export function checkSharedSecret(req: Request, secretName: string, extraHeaders: string[] = []):
  { ok: true } | { ok: false; status: 401 | 503; error: string } {
  const required = requiredSecret(secretName);
  if (!required.ok) return required;
  const auth = req.headers.get("authorization");
  if (bearerMatches(auth, required.secret)) return { ok: true };
  for (const h of extraHeaders) {
    const v = req.headers.get(h);
    if (v && safeEqual(v, required.secret)) return { ok: true };
  }
  return { ok: false, status: 401, error: "unauthorized" };
}

export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const got = header.slice("sha256=".length).trim();
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(got, "hex"));
  } catch {
    return false;
  }
}

export function metaChallenge(url: URL, verifyToken: string): { ok: true; challenge: string } | { ok: false; status: 403 | 503; error: string } {
  if (!verifyToken) return { ok: false, status: 503, error: "META_WEBHOOK_VERIFY_TOKEN is not configured" };
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (mode === "subscribe" && safeEqual(token, verifyToken) && challenge) return { ok: true, challenge };
  return { ok: false, status: 403, error: "verification failed" };
}

/** ElevenLabs post-call HMAC: header elevenlabs-signature = t=timestamp,v0=hex. */
export function verifyElevenLabsSignature(rawBody: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => {
    const [k, ...rest] = p.trim().split("=");
    return [k, rest.join("=")];
  }));
  const ts = Number(parts.t);
  const sig = parts.v0 ?? "";
  if (!Number.isFinite(ts) || !sig) return false;
  if (Math.abs(nowSec - ts) > 60 * 30) return false;
  const expected = createHmac("sha256", secret).update(`${ts}.${rawBody}`, "utf8").digest("hex");
  try {
    return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(sig, "hex"));
  } catch {
    return false;
  }
}

export async function readWebhookBody(req: Request): Promise<{ raw: string; body: Record<string, unknown> }> {
  const raw = await req.text();
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const body: Record<string, unknown> = {};
    for (const [k, v] of params.entries()) body[k] = v;
    return { raw, body };
  }
  if (!raw.trim()) return { raw, body: {} };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return { raw, body: parsed as Record<string, unknown> };
    return { raw, body: { payload: parsed } };
  } catch {
    return { raw, body: { raw } };
  }
}
