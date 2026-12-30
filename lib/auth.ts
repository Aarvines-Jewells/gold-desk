import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { query } from "./db";
import { canAccessPath, denyHome, roleHome } from "./access";
import {
  APPROVERS, BOOKS, CAN_PAY, CAN_WRITE_TICKETS, COMPLIANCE_DESK, HR_DESK, HR_EDIT, LEADS_DESK, MARKETING_DESK, MULTI_STORE, PAYROLL_PAY, ROLES, SENIOR, TOTP_ROLES, TREASURY_DESK,
  geofenceOk, ipAllowed, type Role,
} from "./rbac";

export type { Role };
export { APPROVERS, BOOKS, CAN_PAY, CAN_WRITE_TICKETS, COMPLIANCE_DESK, HR_DESK, HR_EDIT, LEADS_DESK, MARKETING_DESK, MULTI_STORE, PAYROLL_PAY, ROLES, SENIOR, TOTP_ROLES, TREASURY_DESK };
export { canAccessPath, denyHome, roleHome };
export type User = { id: number; email: string; name: string; role: Role; store_id: number | null; totp_enabled: boolean };

const COOKIE = "gd_session";
const PENDING = "gd_2fa";
const HOURS = 12;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(s);
}

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "").split(",")[0].trim();
}

export async function startSession(userId: number) {
  const raw = randomBytes(24).toString("hex");
  const h = await headers();
  const [user] = await query<{ store_id: number | null }>("select store_id from users where id = $1", [userId]);
  await query(
    `insert into sessions (user_id, token_hash, ip, user_agent, store_id) values ($1,$2,$3,$4,$5)`,
    [userId, hashToken(raw), await clientIp(), (h.get("user-agent") ?? "").slice(0, 200), user?.store_id ?? null],
  );
  const token = await new SignJWT({ uid: userId, sid: raw })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${HOURS}h`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: HOURS * 3600,
  });
  (await cookies()).delete(PENDING);
}

export async function startPending2fa(userId: number) {
  const token = await new SignJWT({ uid: userId, pending: true })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(secret());
  (await cookies()).set(PENDING, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600 });
}

export async function pending2faUser(): Promise<number | null> {
  const token = (await cookies()).get(PENDING)?.value;
  if (!token) return null;
  try {
    const payload = (await jwtVerify(token, secret(), { algorithms: ["HS256"] })).payload;
    return payload.pending === true && typeof payload.uid === "number" ? payload.uid : null;
  } catch {
    return null;
  }
}

export async function endSession() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (token) {
    try {
      const sid = (await jwtVerify(token, secret(), { algorithms: ["HS256"] })).payload.sid;
      if (typeof sid === "string") await query("update sessions set revoked_at = now() where token_hash = $1 and revoked_at is null", [hashToken(sid)]);
    } catch { /* cookie already invalid */ }
  }
  (await cookies()).delete(COOKIE);
  (await cookies()).delete(PENDING);
}

/** Store IP allowlist and optional geofence. Empty allowlist and 0 radius skip the check. */
export async function storeAccessProblem(storeId: number | null, lat?: number | null, lng?: number | null): Promise<string | null> {
  if (!storeId) return null;
  const [store] = await query<{ ip_allowlist: string; geofence_lat: number | null; geofence_lng: number | null; geofence_m: number }>(
    "select ip_allowlist, geofence_lat, geofence_lng, geofence_m from stores where id = $1",
    [storeId],
  );
  if (!store) return null;
  const ip = await clientIp();
  if (store.ip_allowlist && ip && !ipAllowed(store.ip_allowlist, ip)) return "This network is not allowed for this store.";
  if (!geofenceOk({ lat: store.geofence_lat, lng: store.geofence_lng, radiusM: store.geofence_m, userLat: lat ?? null, userLng: lng ?? null }))
    return "This device is outside the store geofence.";
  return null;
}

/** The signed-in user, re-read from the database so a deactivated account loses access at once. */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  let uid: unknown, sid: unknown;
  try {
    const payload = (await jwtVerify(token, secret(), { algorithms: ["HS256"] })).payload;
    uid = payload.uid;
    sid = payload.sid;
  } catch {
    return null;
  }
  if (typeof uid !== "number") return null;
  if (typeof sid === "string") {
    const [session] = await query<{ id: number }>(
      "select id from sessions where token_hash = $1 and user_id = $2 and revoked_at is null",
      [hashToken(sid), uid],
    );
    if (!session) return null;
    await query("update sessions set last_seen = now() where id = $1", [session.id]);
  }
  const [user] = await query<User>(
    "select id, email, name, role, store_id, totp_enabled from users where id = $1 and active",
    [uid],
  );
  return user ?? null;
}

async function requestPath(): Promise<string | null> {
  try {
    return (await headers()).get("x-pathname");
  } catch {
    return null;
  }
}

export async function requireUser(roles?: Role[]): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  const path = await requestPath();
  if (path && !canAccessPath(user.role, path)) redirect(denyHome(user.role));
  if (roles && !roles.includes(user.role)) redirect(denyHome(user.role));
  return user;
}
