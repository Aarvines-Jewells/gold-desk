import "server-only";
import { MARKETING_SCHEMA } from "./marketing-schema";
import { OS_SCHEMA } from "./os-schema";
import { OS_SCHEMA_V2 } from "./os-schema-v2";
import { OS_SCHEMA_V3 } from "./os-schema-v3";
import { OS_SCHEMA_V4 } from "./os-schema-v4";
import { SCHEMA } from "./schema";

// One query interface over two drivers: Postgres in production (DATABASE_URL),
// PGlite (Postgres in-process, stored in .data/) for local development.

export type Row = Record<string, unknown>;
export type Query = <T = Row>(text: string, params?: unknown[]) => Promise<T[]>;

type Driver = { query: Query; tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T> };

async function connect(): Promise<Driver> {
  let driver: Driver;
  // Vercel's database add-ons can be installed with a custom prefix (for example STORAGE_).
  const url =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.STORAGE_DATABASE_URL ||
    process.env.STORAGE_POSTGRES_URL;
  if (url) {
    const postgres = (await import("postgres")).default;
    // prepare:false keeps it compatible with pooled (PgBouncer) connection strings.
    const sql = postgres(url, { max: 3, idle_timeout: 20, prepare: false, onnotice: () => {} });
    type Runner = { unsafe: (t: string, p?: never[]) => Promise<unknown> };
    const run = (s: Runner): Query =>
      (async (text: string, params: unknown[] = []) => (await s.unsafe(text, params as never[])) as unknown[]) as Query;
    driver = {
      query: run(sql as unknown as Runner),
      tx: (fn) => sql.begin((t) => fn(run(t as unknown as Runner))) as unknown as Promise<never>,
    };
    // One implicit transaction; the lock stops two instances starting at once from colliding.
    await sql.unsafe("select pg_advisory_xact_lock(771001);" + SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3 + OS_SCHEMA_V4);
  } else {
    if (process.env.NODE_ENV === "production" && !process.env.ALLOW_LOCAL_DB)
      throw new Error("DATABASE_URL is required in production");
    const { PGlite } = await import("@electric-sql/pglite");
    const { mkdirSync } = await import("node:fs");
    const dir = process.env.PGLITE_DIR ?? ".data/pg";
    mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    driver = {
      query: (async (text: string, params: unknown[] = []) => (await db.query(text, params)).rows) as Query,
      tx: (fn) =>
        db.transaction((t) =>
          fn((async (text: string, params: unknown[] = []) => (await t.query(text, params)).rows) as Query),
        ),
    };
    await db.exec(SCHEMA + OS_SCHEMA + OS_SCHEMA_V2 + MARKETING_SCHEMA + OS_SCHEMA_V3 + OS_SCHEMA_V4);
  }
  await seedOwner(driver.query);
  try {
    const { syncBooks } = await import("./postings");
    await syncBooks(driver.query);
  } catch (err) {
    console.error("Ledger sync failed", err instanceof Error ? err.message : err);
  }
  if (process.env.SEED_DEMO === "1") {
    const { seedDemo } = await import("./seed-demo");
    await seedDemo(driver.query);
  }
  return driver;
}

async function seedOwner(query: Query) {
  const [{ n }] = await query<{ n: number }>("select count(*)::int as n from users");
  if (n > 0) return;
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD;
  if (!email || !password) return;
  const bcrypt = (await import("bcryptjs")).default;
  await query(
    "insert into users (email, name, role, password_hash) values ($1, $2, 'owner', $3) on conflict do nothing",
    [email, "Owner", await bcrypt.hash(password, 12)],
  );
}

const g = globalThis as unknown as { __goldDeskDb?: Promise<Driver> };
const driver = () => (g.__goldDeskDb ??= connect());

export const query: Query = async (text, params) => (await driver()).query(text, params);
export const tx = async <T>(fn: (q: Query) => Promise<T>): Promise<T> => (await driver()).tx(fn);
