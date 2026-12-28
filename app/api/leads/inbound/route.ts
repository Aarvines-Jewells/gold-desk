import { query } from "@/lib/db";
import { defaultStoreId } from "@/lib/scope";
import { mobile } from "@/lib/rules";
import { routePincode } from "@/lib/ops-rules";

/** WhatsApp, Meta Lead Ads, or cloud telephony. Header Authorization: Bearer LEAD_WEBHOOK_SECRET. */
export async function POST(req: Request) {
  const secret = process.env.LEAD_WEBHOOK_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const name = String(body.name ?? body.full_name ?? "Lead").slice(0, 80);
  const phone = mobile(String(body.phone ?? body.mobile ?? ""));
  if (!phone) return Response.json({ error: "phone required" }, { status: 400 });
  const source = String(body.source ?? body.channel ?? "whatsapp").slice(0, 40);
  const channel = source.includes("meta") ? "meta" : source.includes("tele") || source.includes("exo") ? "telephony" : "whatsapp";
  const pin = String(body.pincode ?? "").slice(0, 6);
  const routes = await query<{ pincode: string; store_id: number }>("select pincode, store_id from pincode_routes");
  const storeId = routePincode(pin, routes.map((r) => ({ pincode: r.pincode, storeId: r.store_id })), await defaultStoreId());
  const [{ id }] = await query<{ id: number }>(
    `insert into leads (store_id, name, phone, channel, source, pincode) values ($1,$2,$3,$4,$5,$6) returning id`,
    [storeId, name, phone, channel, source, pin],
  );
  await query("insert into inbound_lead_log (source, payload, lead_id) values ($1,$2::text::jsonb,$3)", [source, JSON.stringify(body), id]);
  return Response.json({ ok: true, lead_id: id, store_id: storeId });
}
