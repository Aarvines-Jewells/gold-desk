import { runEodDigest } from "@/lib/digest";

/** Vercel Cron: 9 PM IST is 15:30 UTC. Safe no-op send when outbound URLs are empty. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return Response.json(await runEodDigest());
}
