import { runDailyPickup } from "@/lib/pickup-job";

/** Vercel Cron calls this at 09:00 IST. Set CRON_SECRET and send it as Authorization: Bearer. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await runDailyPickup();
  return Response.json(result);
}
