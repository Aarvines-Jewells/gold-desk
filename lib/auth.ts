import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import { query } from "./db";

export type Role = "owner" | "manager" | "counter" | "field" | "accountant";
export type User = { id: number; email: string; name: string; role: Role };

export const ROLES: Role[] = ["owner", "manager", "counter", "field", "accountant"];
export const CAN_WRITE_TICKETS: Role[] = ["owner", "manager", "counter", "field"];
/** Recording money paid out. The accountant can pay but cannot create or change tickets. */
export const CAN_PAY: Role[] = ["owner", "manager", "counter", "field", "accountant"];
/** Approvals, the purchase register, the hold list and viewing ID photos. */
export const SENIOR: Role[] = ["owner", "manager"];

const COOKIE = "gd_session";
const HOURS = 12;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set to at least 32 characters");
  return new TextEncoder().encode(s);
}

export async function startSession(userId: number) {
  const token = await new SignJWT({ uid: userId })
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
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

/** The signed-in user, re-read from the database so a deactivated account loses access at once. */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  let uid: unknown;
  try {
    uid = (await jwtVerify(token, secret(), { algorithms: ["HS256"] })).payload.uid;
  } catch {
    return null;
  }
  if (typeof uid !== "number") return null;
  const [user] = await query<User>(
    "select id, email, name, role from users where id = $1 and active",
    [uid],
  );
  return user ?? null;
}

export async function requireUser(roles?: Role[]): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (roles && !roles.includes(user.role)) redirect("/app?error=" + encodeURIComponent("You do not have access to that."));
  return user;
}
