import { syncBullion } from "@/lib/bullion";
import { refreshAlerts } from "@/lib/alerts";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const bullion = await syncBullion();
  const alerts = await refreshAlerts();
  return Response.json({ bullion, alerts: alerts.length });
}
