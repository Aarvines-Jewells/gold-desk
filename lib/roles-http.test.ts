import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { SignJWT } from "jose";
import { MARKETING_SCHEMA } from "./marketing-schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { OS_SCHEMA_V2 } from "./os-schema-v2.ts";
import { OS_SCHEMA_V3 } from "./os-schema-v3.ts";
import { SCHEMA } from "./schema.ts";

const url = "postgres://golddesk:golddesk@127.0.0.1:5432/golddesk_roles";
const SECRET = "dev-secret-dev-secret-dev-secret-12";

async function waitFor(child: ChildProcess, port: number) {
  const start = Date.now();
  while (Date.now() - start < 40_000) {
    if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(2000) });
      if (res.status && res.status < 500) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("server did not start");
}

async function sessionCookie(userId: number, raw: string) {
  const token = await new SignJWT({ uid: userId, sid: raw })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("12h")
    .sign(new TextEncoder().encode(SECRET));
  return `gd_session=${token}`;
}

test("owner, marketing and hr can open their homes and are blocked from foreign desks", async (t) => {
  if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) {
    t.skip("production build is required for next start");
    return;
  }
  let sql: { unsafe: (t: string, p?: never[]) => Promise<unknown>; end: (o?: { timeout: number }) => Promise<void> } | null = null;
  try {
    const postgres = (await import("postgres")).default;
    const admin = postgres("postgres://golddesk:golddesk@127.0.0.1:5432/postgres", { max: 1, prepare: false, onnotice: () => {} });
    await admin.unsafe("drop database if exists golddesk_roles");
    await admin.unsafe("create database golddesk_roles owner golddesk");
    await admin.end({ timeout: 2 });
    sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  } catch {
    t.skip("throwaway Postgres is not available");
    return;
  }

  const bcrypt = (await import("bcryptjs")).default;
  const hash = await bcrypt.hash("password12", 4);
  await sql.unsafe(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3);
  await sql.unsafe(`
    insert into users (email, name, role, password_hash) values
      ('owner@roles.test', 'Owner', 'owner', '${hash}');
    insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
    select 'GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', u.id, s.id, now(), 10000
      from users u, stores s where u.email = 'owner@roles.test' and s.code = 'GGN' limit 1;
  `);

  const port = 3019;
  const child = spawn(new URL("../node_modules/.bin/next", import.meta.url).pathname, ["start", "--port", String(port)], {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      DATABASE_URL: url,
      SESSION_SECRET: SECRET,
      OWNER_EMAIL: "owner@roles.test",
      OWNER_PASSWORD: "password12",
      APP_URL: `http://127.0.0.1:${port}`,
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let log = "";
  child.stdout?.on("data", (d) => { log += d; });
  child.stderr?.on("data", (d) => { log += d; });

  try {
    await waitFor(child, port);
    await sql.unsafe(`
      insert into users (email, name, role, password_hash) values
        ('mkt@roles.test', 'Meera', 'marketing', '${hash}'),
        ('hr@roles.test', 'Hari', 'hr', '${hash}');
    `);
    const users = await sql.unsafe("select id, email, role from users where email like '%@roles.test'") as { id: number; email: string; role: string }[];
    const byEmail = Object.fromEntries(users.map((u) => [u.email, u]));
    const raw = { owner: "a".repeat(48), mkt: "b".repeat(48), hr: "c".repeat(48) };
    const { createHash } = await import("node:crypto");
    const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
    await sql.unsafe(`
      insert into sessions (user_id, token_hash) values
        (${byEmail["owner@roles.test"].id}, '${hashToken(raw.owner)}'),
        (${byEmail["mkt@roles.test"].id}, '${hashToken(raw.mkt)}'),
        (${byEmail["hr@roles.test"].id}, '${hashToken(raw.hr)}');
    `);

    const base = `http://127.0.0.1:${port}`;
    const get = (path: string, cookie: string) => fetch(base + path, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(15_000) });

    const ownerHome = await get("/app/overview", await sessionCookie(byEmail["owner@roles.test"].id, raw.owner));
    const mktHome = await get("/app/marketing", await sessionCookie(byEmail["mkt@roles.test"].id, raw.mkt));
    const hrHome = await get("/app/staff", await sessionCookie(byEmail["hr@roles.test"].id, raw.hr));
    assert.equal(ownerHome.status, 200, log);
    assert.equal(mktHome.status, 200, log);
    assert.equal(hrHome.status, 200, log);

    const mktBlocked = await get("/app/books", await sessionCookie(byEmail["mkt@roles.test"].id, raw.mkt));
    const hrBlocked = await get("/app/tickets/1", await sessionCookie(byEmail["hr@roles.test"].id, raw.hr));
    assert.ok([302, 303, 307].includes(mktBlocked.status), `marketing books ${mktBlocked.status} ${log}`);
    assert.ok([302, 303, 307].includes(hrBlocked.status), `hr ticket ${hrBlocked.status} ${log}`);
    assert.match(mktBlocked.headers.get("location") ?? "", /\/app\/marketing/);
    assert.match(hrBlocked.headers.get("location") ?? "", /\/app\/staff/);

    const ticket = await sql.unsafe("select customer_name from tickets where number = 'GD-00003'") as { customer_name: string }[];
    assert.equal(ticket[0].customer_name, "Prod Seller");
    assert.equal(/gd_ticket_frozen|can no longer be changed/.test(log), false, log);
  } finally {
    await sql.end({ timeout: 2 });
    if (child.pid) {
      try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    }
    await new Promise((r) => setTimeout(r, 300));
    if (child.pid && child.exitCode === null) {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  }
});
