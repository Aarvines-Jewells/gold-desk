import { captureLead, resolveStoreId } from "./lead-capture.ts";
import type { Query } from "./query.ts";
import { mobile } from "./rules.ts";

export type AgentBooking = {
  appointmentId: number;
  leadId: number;
  store: { id: number; code: string; name: string; address: string; phone: string; hours: string; pincode: string };
  slotAt: string;
  visitType: "shop" | "doorstep";
  name: string;
  phone: string;
};

export async function bookAgentAppointment(q: Query, body: Record<string, unknown>): Promise<AgentBooking | { error: string; status: number }> {
  const name = String(body.name ?? body.full_name ?? "").trim().slice(0, 80);
  const phone = mobile(String(body.phone ?? body.mobile ?? ""));
  if (!name || !phone) return { error: "name and a 10-digit mobile are required", status: 400 };
  const slotAt = String(body.slot_at ?? body.slot ?? "").trim();
  if (!slotAt || Number.isNaN(Date.parse(slotAt))) return { error: "slot_at must be a date and time", status: 400 };
  const visitType = String(body.visit_type ?? body.visit ?? "shop") === "doorstep" ? "doorstep" : "shop";
  const address = String(body.address ?? "").trim().slice(0, 200);
  if (visitType === "doorstep" && address.length < 5) return { error: "doorstep visits need an address", status: 400 };

  const resolved = await resolveStoreId(q, {
    storeCode: String(body.store_code ?? body.store ?? ""),
    pincode: String(body.pincode ?? ""),
    dialled: String(body.dialled ?? body.to_number ?? ""),
  });
  const [store] = await q<AgentBooking["store"]>(
    "select id, code, name, address, phone, hours, pincode from stores where id = $1",
    [resolved.storeId],
  );
  if (!store) return { error: "store not found", status: 404 };

  const lead = await captureLead(q, {
    name, phone,
    channel: String(body.channel ?? body.source ?? resolved.channel ?? "direct_call"),
    source: String(body.source ?? resolved.campaign ?? "ai_agent"),
    pincode: String(body.pincode ?? ""),
    storeId: store.id,
    notes: String(body.notes ?? "Booked by the calling agent").slice(0, 300),
  });
  if ("error" in lead) return { error: lead.error, status: 400 };

  const [{ id }] = await q<{ id: number }>(
    `insert into appointments (store_id, lead_id, name, phone, slot_at, address, visit_type)
     values ($1,$2,$3,$4,$5::timestamptz,$6,$7) returning id`,
    [store.id, lead.leadId, name, phone, slotAt, address, visitType],
  );
  await q("update leads set status = case when status in ('won','lost') then status else 'booked' end where id = $1", [lead.leadId]);
  return { appointmentId: id, leadId: lead.leadId, store, slotAt, visitType, name, phone };
}
