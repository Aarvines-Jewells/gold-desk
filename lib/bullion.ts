import "server-only";
import { query } from "./db";
import { parseBullionRate } from "./hedge-rules";

export async function latestBullion(): Promise<{ rate: number; source: string; fetched_at: Date } | null> {
  const [row] = await query<{ rate: number; source: string; fetched_at: Date }>(
    "select rate::float8 as rate, source, fetched_at from bullion_ticks order by id desc limit 1",
  );
  return row ?? null;
}

export async function syncBullion(): Promise<{ rate: number | null; source: string; skipped: boolean }> {
  const url = process.env.IBJA_RATE_URL || process.env.MCX_RATE_URL;
  if (!url) {
    const last = await latestBullion();
    return { rate: last?.rate ?? null, source: last?.source ?? "manual", skipped: true };
  }
  try {
    const token = process.env.IBJA_RATE_TOKEN || process.env.MCX_RATE_TOKEN;
    const res = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    const json = await res.json();
    const rate = parseBullionRate(json);
    if (!rate) return { rate: null, source: "feed", skipped: false };
    const source = process.env.IBJA_RATE_URL ? "ibja" : "mcx";
    await query("insert into bullion_ticks (source, karat, rate, raw) values ($1, 24, $2, $3::text::jsonb)", [source, rate, JSON.stringify(json)]);
    return { rate, source, skipped: false };
  } catch {
    return { rate: null, source: "feed", skipped: false };
  }
}

export async function pushHqRateToBranches(userId: number, marketRate: number) {
  const stores = await query<{ id: number }>("select id from stores where active and not is_test");
  for (const s of stores) {
    const [prev] = await query<{ config: Record<string, unknown> }>(
      "select config from rate_snapshots where store_id = $1 order by id desc limit 1", [s.id],
    );
    if (!prev) continue;
    const config = { ...prev.config, marketRate };
    await query("insert into rate_snapshots (config, created_by, store_id) values ($1::text::jsonb, $2, $3)", [JSON.stringify(config), userId, s.id]);
  }
}
