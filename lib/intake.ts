/** Create or link leads, tracking-number lookup, call logs and AI bookings. Query is injected so tests can use PGlite. */

import { channelFromVisit, funnelChannel, mapChannel, phoneTail, readClickIds, type ClickIds, type LeadChannel } from "./channels.ts";
import { callerLeadPhone, parseCallPayload, type ParsedCall } from "./calls.ts";
import { routePincode } from "./ops-rules.ts";
import { mobile } from "./rules.ts";

export type QueryFn = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

export type LeadDraft = {
  storeId: number;
  name: string;
  phone: string;
  channel: LeadChannel | string;
  source: string;
  pincode?: string;
  notes?: string;
  click?: Partial<ClickIds>;
  trackingNumber?: string;
  campaignLabel?: string;
};

export async function defaultStoreId(q: QueryFn): Promise<number> {
  const [row] = await q<{ id: number }>("select id from stores where code = 'GGN' order by id limit 1");
  if (row) return row.id;
  const [any] = await q<{ id: number }>("select id from stores order by id limit 1");
  if (!any) throw new Error("No store is set up");
  return any.id;
}

export async function storeIdForPincode(q: QueryFn, pin: string): Promise<number> {
  const routes = await q<{ pincode: string; store_id: number }>("select pincode, store_id from pincode_routes");
  return routePincode(pin, routes.map((r) => ({ pincode: r.pincode, storeId: r.store_id })), await defaultStoreId(q));
}

export async function lookupTrackingNumber(q: QueryFn, dialled: string): Promise<{
  id: number; store_id: number; channel: string; campaign_label: string; phone: string;
} | null> {
  const key = phoneTail(dialled);
  if (key.length < 8) return null;
  const [row] = await q<{ id: number; store_id: number; channel: string; campaign_label: string; phone: string }>(
    "select id, store_id, channel, campaign_label, phone from tracking_numbers where phone_key = $1 and active",
    [key],
  );
  return row ?? null;
}

export async function findOpenLead(q: QueryFn, storeId: number, phone: string): Promise<number | null> {
  const key = phoneTail(phone);
  if (key.length < 8) return null;
  const [row] = await q<{ id: number }>(
    `select id from leads
      where store_id = $1 and right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $2
        and status not in ('won','lost')
      order by id desc limit 1`,
    [storeId, key],
  );
  return row?.id ?? null;
}

export async function insertLead(q: QueryFn, draft: LeadDraft): Promise<number> {
  const click = readClickIds((draft.click ?? {}) as Record<string, unknown>);
  const channel = mapChannel(draft.channel, "website");
  const [{ id }] = await q<{ id: number }>(
    `insert into leads (
        store_id, name, phone, channel, source, pincode, notes,
        utm_source, utm_medium, utm_campaign, utm_term, utm_content,
        gclid, fbclid, wbraid, gbraid, tracking_number, campaign_label
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
      returning id`,
    [
      draft.storeId, draft.name.slice(0, 80), draft.phone.slice(0, 20), channel, draft.source.slice(0, 40),
      (draft.pincode ?? "").slice(0, 6), (draft.notes ?? "").slice(0, 300),
      click.utm_source, click.utm_medium, click.utm_campaign, click.utm_term, click.utm_content,
      click.gclid, click.fbclid, click.wbraid, click.gbraid,
      (draft.trackingNumber ?? "").slice(0, 20), (draft.campaignLabel ?? "").slice(0, 80),
    ],
  );
  return id;
}

export async function upsertLead(q: QueryFn, draft: LeadDraft): Promise<number> {
  const existing = draft.phone ? await findOpenLead(q, draft.storeId, draft.phone) : null;
  if (existing) {
    const click = readClickIds((draft.click ?? {}) as Record<string, unknown>);
    await q(
      `update leads set
          name = case when name in ('Lead','WhatsApp lead','Instagram lead','Caller') then $2 else name end,
          channel = $3, source = coalesce(nullif($4,''), source),
          pincode = case when pincode = '' then $5 else pincode end,
          gclid = case when gclid = '' then $6 else gclid end,
          fbclid = case when fbclid = '' then $7 else fbclid end,
          wbraid = case when wbraid = '' then $8 else wbraid end,
          gbraid = case when gbraid = '' then $9 else gbraid end,
          tracking_number = case when tracking_number = '' then $10 else tracking_number end,
          campaign_label = case when campaign_label = '' then $11 else campaign_label end
        where id = $1`,
      [
        existing, draft.name.slice(0, 80), mapChannel(draft.channel, "website"), draft.source.slice(0, 40),
        (draft.pincode ?? "").slice(0, 6), click.gclid, click.fbclid, click.wbraid, click.gbraid,
        (draft.trackingNumber ?? "").slice(0, 20), (draft.campaignLabel ?? "").slice(0, 80),
      ],
    );
    return existing;
  }
  return insertLead(q, draft);
}

export async function logInbound(q: QueryFn, source: string, payload: unknown, leadId: number | null) {
  await q("insert into inbound_lead_log (source, payload, lead_id) values ($1,$2::text::jsonb,$3)", [
    source.slice(0, 40), JSON.stringify(payload ?? {}), leadId,
  ]);
}

export function leadFromInboundBody(body: Record<string, unknown>): {
  name: string; phone: string | null; channel: LeadChannel; source: string; pincode: string; click: ClickIds;
} {
  const click = readClickIds(body);
  const source = String(body.source ?? body.channel ?? click.utm_source ?? "whatsapp").slice(0, 40);
  const explicit = String(body.channel ?? body.source ?? "");
  const channel = explicit ? mapChannel(explicit, channelFromVisit(click, click.utm_source)) : channelFromVisit(click, source);
  const phone = mobile(String(body.phone ?? body.mobile ?? body.from ?? ""));
  return {
    name: String(body.name ?? body.full_name ?? "Lead").slice(0, 80),
    phone,
    channel,
    source,
    pincode: String(body.pincode ?? "").replace(/\D/g, "").slice(0, 6),
    click,
  };
}

export async function recordCall(q: QueryFn, body: Record<string, unknown>, providerHint = ""): Promise<{
  callId: number; leadId: number | null; storeId: number; channel: string; parsed: ParsedCall;
}> {
  const parsed = parseCallPayload(body, providerHint);
  const tracking = parsed.toNumber ? await lookupTrackingNumber(q, parsed.toNumber) : null;
  const storeId = tracking?.store_id ?? await defaultStoreId(q);
  const channel = tracking ? mapChannel(tracking.channel, "direct_call") : "direct_call";
  const caller = callerLeadPhone(parsed.fromNumber);
  let leadId: number | null = null;
  if (caller) {
    leadId = await upsertLead(q, {
      storeId,
      name: "Caller",
      phone: caller,
      channel,
      source: tracking?.campaign_label || channel,
      trackingNumber: tracking?.phone ?? parsed.toNumber,
      campaignLabel: tracking?.campaign_label ?? "",
      notes: parsed.summary || parsed.outcome,
    });
    if (parsed.outcome === "booked_visit") {
      await q("update leads set status = case when status in ('won','lost') then status else 'booked' end where id = $1", [leadId]);
    } else if (parsed.outcome === "answered" || parsed.outcome === "transferred") {
      await q("update leads set status = case when status = 'new' then 'contacted' else status end where id = $1", [leadId]);
    }
  }
  const existing = parsed.externalCallId
    ? await q<{ id: number }>("select id from call_logs where provider = $1 and external_call_id = $2", [parsed.provider, parsed.externalCallId])
    : [];
  let callId: number;
  if (existing[0]) {
    callId = existing[0].id;
    await q(
      `update call_logs set lead_id = coalesce($2, lead_id), store_id = $3, from_number = $4, to_number = $5,
              direction = $6, status = $7, duration_sec = $8, recording_url = case when $9 = '' then recording_url else $9 end,
              transcript = case when $10 = '' then transcript else $10 end, summary = case when $11 = '' then summary else $11 end,
              outcome = $12, ai_handled = $13, raw_payload = $14::text::jsonb
        where id = $1`,
      [
        callId, leadId, storeId, parsed.fromNumber, parsed.toNumber, parsed.direction, parsed.status, parsed.durationSec,
        parsed.recordingUrl, parsed.transcript, parsed.summary, parsed.outcome, parsed.aiHandled, JSON.stringify(body),
      ],
    );
  } else {
    const [row] = await q<{ id: number }>(
      `insert into call_logs (
          lead_id, store_id, provider, external_call_id, from_number, to_number, direction, status,
          duration_sec, recording_url, transcript, summary, outcome, ai_handled, raw_payload
        ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::text::jsonb)
        returning id`,
      [
        leadId, storeId, parsed.provider, parsed.externalCallId, parsed.fromNumber, parsed.toNumber, parsed.direction,
        parsed.status, parsed.durationSec, parsed.recordingUrl, parsed.transcript, parsed.summary, parsed.outcome,
        parsed.aiHandled, JSON.stringify(body),
      ],
    );
    callId = row.id;
  }
  await logInbound(q, parsed.provider, body, leadId);
  return { callId, leadId, storeId, channel: funnelChannel(channel), parsed };
}

export async function resolveStoreForBooking(q: QueryFn, opts: { storeCode?: string; pincode?: string }): Promise<{ id: number; code: string; name: string; address: string; phone: string; hours: string } | null> {
  if (opts.storeCode) {
    const [row] = await q<{ id: number; code: string; name: string; address: string; phone: string; hours: string }>(
      "select id, code, name, address, phone, hours from stores where upper(code) = upper($1) and active",
      [opts.storeCode],
    );
    if (row) return row;
  }
  const storeId = opts.pincode ? await storeIdForPincode(q, opts.pincode) : await defaultStoreId(q);
  const [row] = await q<{ id: number; code: string; name: string; address: string; phone: string; hours: string }>(
    "select id, code, name, address, phone, hours from stores where id = $1",
    [storeId],
  );
  return row ?? null;
}

export async function bookInboundAppointment(q: QueryFn, body: Record<string, unknown>): Promise<{
  appointmentId: number; leadId: number; store: { id: number; code: string; name: string; address: string; phone: string; hours: string };
  slotAt: string; visitType: "shop" | "doorstep";
} | { error: string; status: number }> {
  const name = String(body.name ?? body.full_name ?? "").trim().slice(0, 80);
  const phone = mobile(String(body.phone ?? body.mobile ?? ""));
  const slotAt = String(body.slot_at ?? body.slotAt ?? body.datetime ?? "").trim();
  if (!name || !phone) return { error: "name and a 10-digit Indian mobile are required", status: 400 };
  if (!slotAt || Number.isNaN(Date.parse(slotAt))) return { error: "slot_at must be a date and time", status: 400 };
  const visitType = String(body.visit_type ?? body.visitType ?? "shop") === "doorstep" ? "doorstep" : "shop";
  const pincode = String(body.pincode ?? "").replace(/\D/g, "").slice(0, 6);
  const store = await resolveStoreForBooking(q, { storeCode: String(body.store_code ?? body.storeCode ?? ""), pincode });
  if (!store) return { error: "store not found", status: 404 };
  const click = readClickIds(body);
  const channel = mapChannel(String(body.channel ?? body.source ?? "direct_call"), "direct_call");
  const leadId = await upsertLead(q, {
    storeId: store.id, name, phone, channel, source: String(body.source ?? channel), pincode, click,
    notes: String(body.notes ?? "Booked by the calling agent").slice(0, 300),
  });
  await q("update leads set status = case when status in ('won','lost') then status else 'booked' end where id = $1", [leadId]);
  const [{ id }] = await q<{ id: number }>(
    `insert into appointments (store_id, lead_id, name, phone, slot_at, address, visit_type, pincode)
     values ($1,$2,$3,$4,$5::timestamptz,$6,$7,$8) returning id`,
    [store.id, leadId, name, phone, slotAt, String(body.address ?? "").slice(0, 200), visitType, pincode],
  );
  return { appointmentId: id, leadId, store, slotAt, visitType };
}

export async function conversionFacts(q: QueryFn, storeId: number | null) {
  return q<{
    gclid: string; gbraid: string; wbraid: string; fbclid: string; phone: string; channel: string;
    ticket_number: string; signed_at: Date; total: number;
  }>(
    `select l.gclid, l.gbraid, l.wbraid, l.fbclid, l.phone, l.channel,
            t.number as ticket_number, t.signed_at, t.total
       from leads l
       join tickets t on t.id = l.ticket_id and t.status = 'signed'
      where ($1::int is null or l.store_id = $1)
        and (l.gclid <> '' or l.gbraid <> '' or l.wbraid <> '' or l.fbclid <> '' or l.channel in ('google_ads','meta_ads','instagram','meta'))
      order by t.signed_at`,
    [storeId],
  );
}
