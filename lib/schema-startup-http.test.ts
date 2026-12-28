import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { SCHEMA } from "./schema.ts";
import { OS_SCHEMA } from "./os-schema.ts";

const url = process.env.DATABASE_URL_TEST || process.env.GOLD_DESK_TEST_DATABASE_URL
  || "postgres://golddesk:golddesk@127.0.0.1:5432/golddesk_http";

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

test("GET / and POST /login succeed after v2 startup on a database with a signed ticket", async (t) => {
  if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) {
    t.skip("production build is required for next start");
    return;
  }
  let sql: { unsafe: (t: string, p?: never[]) => Promise<unknown>; end: (o?: { timeout: number }) => Promise<void> } | null = null;
  try {
    const postgres = (await import("postgres")).default;
    const admin = postgres("postgres://golddesk:golddesk@127.0.0.1:5432/postgres", { max: 1, prepare: false, onnotice: () => {} });
    await admin.unsafe("drop database if exists golddesk_http");
    await admin.unsafe("create database golddesk_http owner golddesk");
    await admin.end({ timeout: 2 });
    sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  } catch {
    t.skip("throwaway Postgres is not available");
    return;
  }

  await sql.unsafe(SCHEMA + OS_SCHEMA);
  await sql.unsafe(`
    insert into users (email, name, role, password_hash) values ('owner@http.test', 'Owner', 'owner', 'x');
    insert into tickets (number, status, customer_name, phone, source, visit_type, created_by, store_id, signed_at, total)
    select 'GD-00003', 'signed', 'Prod Seller', '9876543210', 'walkin', 'shop', u.id, s.id, now(), 10000
      from users u, stores s where s.code = 'GGN' limit 1;
  `);
  await sql.end({ timeout: 2 });

  const port = 3017;
  // Production start, so this can run beside a local next dev server.
  const child = spawn(new URL("../node_modules/.bin/next", import.meta.url).pathname, ["start", "--port", String(port)], {
    cwd: new URL("..", import.meta.url).pathname,
    env: {
      ...process.env,
      DATABASE_URL: url,
      SESSION_SECRET: "dev-secret-dev-secret-dev-secret-12",
      OWNER_EMAIL: "owner@http.test",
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
    const home = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(10_000) });
    const loginGet = await fetch(`http://127.0.0.1:${port}/login`, { signal: AbortSignal.timeout(10_000) });
    const loginPost = await fetch(`http://127.0.0.1:${port}/login`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "email=owner@http.test&password=password12",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(home.status, 200, log);
    assert.equal(loginGet.status, 200, log);
    assert.notEqual(loginPost.status, 500, log);
    assert.equal(/gd_ticket_frozen|can no longer be changed/.test(log), false, log);
  } finally {
    if (child.pid) {
      try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
    }
    await new Promise((r) => setTimeout(r, 300));
    if (child.pid && child.exitCode === null) {
      try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    }
  }
});
