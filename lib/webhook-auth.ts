import { createHmac, timingSafeEqual } from "node:crypto";

export type AuthFail = { ok: false; status: 401 | 503; error: string };
export type AuthOk = { ok: true };

const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
};

/** Require a configured bearer / header secret. Empty env is 503, never an open webhook. */
export function requireSharedSecret(req: Request, envName: string): AuthOk | AuthFail {
  const secret = process.env[envName]?.trim() ?? "";
  if (!secret) return { ok: false, status: 503, error: `${envName} is not configured` };
  const header = req.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  const alt = (req.headers.get("x-webhook-secret") ?? req.headers.get("x-gold-desk-secret") ?? "").trim();
  const url = new URL(req.url);
  const query = (url.searchParams.get("secret") ?? "").trim();
  const given = bearer || alt || query;
  if (!given || !safeEqual(given, secret)) return { ok: false, status: 401, error: "unauthorized" };
  return { ok: true };
}

export function metaHubChallenge(url: URL): { ok: true; challenge: string } | AuthFail {
  const token = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim() ?? "";
  if (!token) return { ok: false, status: 503, error: "META_WEBHOOK_VERIFY_TOKEN is not configured" };
  const mode = url.searchParams.get("hub.mode") ?? "";
  const verify = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  if (mode !== "subscribe" || !challenge || !safeEqual(verify, token)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  return { ok: true, challenge };
}

export function verifyMetaSignature(rawBody: string, header: string | null): AuthOk | AuthFail {
  const secret = process.env.META_APP_SECRET?.trim() ?? "";
  if (!secret) return { ok: false, status: 503, error: "META_APP_SECRET is not configured" };
  const given = (header ?? "").trim();
  const expected = "sha256=" + createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  if (!given || !safeEqual(given, expected)) return { ok: false, status: 401, error: "unauthorized" };
  return { ok: true };
}

export function verifyElevenLabsSignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.ELEVENLABS_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret || !header) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const given = header.replace(/^sha256=/i, "").trim();
  return safeEqual(given, expected);
}

export function authResponse(fail: AuthFail) {
  return Response.json({ error: fail.error }, { status: fail.status });
}
