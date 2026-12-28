import { mapChannel, readClickIds, type ClickIds } from "./channels.ts";
import { routePincode } from "./ops-rules.ts";
import type { Query } from "./query.ts";
import { mobile } from "./rules.ts";
import { lookupTrackingNumber } from "./tracking.ts";

export type LeadInput = {
  name?: string;
  phone: string;
  channel?: string;
  source?: string;
  pincode?: string;
  storeId?: number | null;
  notes?: string;
  consent?: boolean;
  clicks?: Partial<ClickIds>;
  dialled?: string;
};

export type CapturedLead = { leadId: number; storeId: number; channel: string; created: boolean };

async function defaultStore(q: Query): Promise<number> {
  const [row] = await q<{ id: number }>("select id from stores where code = 'GGN' order by id limit 1");
  if (row) return row.id;
  const [any] = await q<{ id: number }>("select id from stores order by id limit 1");
  if (!any) throw new Error("No store is set up");
  return any.id;
}

export async function resolveStoreId(q: Query, opts: { storeId?: number | null; storeCode?: string; pincode?: string; dialled?: string }): Promise<{ storeId: number; channel?: string; campaign?: string }> {
  if (opts.dialled) {
    const hit = await lookupTrackingNumber(q, opts.dialled);
    if (hit) return { storeId: hit.store_id, channel: hit.channel, campaign: hit.campaign_label };
  }
  if (opts.storeId) return { storeId: opts.storeId };
  if (opts.storeCode) {
    const [row] = await q<{ id: number }>("select id from stores where upper(code) = upper($1) and active limit 1", [opts.storeCode]);
    if (row) return { storeId: row.id };
  }
  const fallback = await defaultStore(q);
  const pin = (opts.pincode ?? "").slice(0, 6);
  if (!pin) return { storeId: fallback };
  const routes = await q<{ pincode: string; store_id: number }>("select pincode, store_id from pincode_routes");
  return { storeId: routePincode(pin, routes.map((r) => ({ pincode: r.pincode, storeId: r.store_id })), fallback) };
}

export async function captureLead(q: Query, input: LeadInput): Promise<CapturedLead | { error: string }> {
  const phone = mobile(input.phone) ?? (input.phone.startsWith("ig:") ? input.phone.slice(0, 40) : null);
  if (!phone) return { error: "phone required" };
  const clicks = { ...readClickIds(null), ...input.clicks };
  const resolved = await resolveStoreId(q, { storeId: input.storeId, pincode: input.pincode, dialled: input.dialled });
  const channel = mapChannel(resolved.channel || input.channel || input.source, "whatsapp");
  const source = (input.source || resolved.campaign || channel).slice(0, 40);
  const name = (input.name || "Lead").slice(0, 80);
  const pin = (input.pincode ?? "").slice(0, 6);

  const [existing] = phone.startsWith("ig:")
    ? await q<{ id: number }>(
      `select id from leads where phone = $1 and store_id = $2 and status not in ('won','lost') order by id desc limit 1`,
      [phone, resolved.storeId],
    )
    : await q<{ id: number }>(
      `select id from leads
        where right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $1
          and store_id = $2
          and status not in ('won','lost')
        order by id desc limit 1`,
      [phone, resolved.storeId],
    );

  if (existing) {
    await q(
      `update leads set
          name = case when name in ('Lead','') then $2 else name end,
          channel = $3,
          source = case when source = '' then $4 else source end,
          pincode = case when pincode = '' then $5 else pincode end,
          gclid = case when gclid = '' then $6 else gclid end,
          fbclid = case when fbclid = '' then $7 else fbclid end,
          wbraid = case when wbraid = '' then $8 else wbraid end,
          gbraid = case when gbraid = '' then $9 else gbraid end,
          utm_source = case when utm_source = '' then $10 else utm_source end,
          utm_medium = case when utm_medium = '' then $11 else utm_medium end,
          utm_campaign = case when utm_campaign = '' then $12 else utm_campaign end,
          utm_term = case when utm_term = '' then $13 else utm_term end,
          utm_content = case when utm_content = '' then $14 else utm_content end,
          notes = case when notes = '' then $15 else notes end
        where id = $1`,
      [existing.id, name, channel, source, pin, clicks.gclid, clicks.fbclid, clicks.wbraid, clicks.gbraid,
        clicks.utm_source, clicks.utm_medium, clicks.utm_campaign, clicks.utm_term, clicks.utm_content, input.notes ?? ""],
    );
    return { leadId: existing.id, storeId: resolved.storeId, channel, created: false };
  }

  const [{ id }] = await q<{ id: number }>(
    `insert into leads (
        store_id, name, phone, channel, source, pincode, notes, marketing_consent,
        gclid, fbclid, wbraid, gbraid, utm_source, utm_medium, utm_campaign, utm_term, utm_content
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      returning id`,
    [resolved.storeId, name, phone, channel, source, pin, (input.notes ?? "").slice(0, 300), Boolean(input.consent),
      clicks.gclid, clicks.fbclid, clicks.wbraid, clicks.gbraid,
      clicks.utm_source, clicks.utm_medium, clicks.utm_campaign, clicks.utm_term, clicks.utm_content],
  );
  return { leadId: id, storeId: resolved.storeId, channel, created: true };
}

export async function logInbound(q: Query, source: string, payload: unknown, leadId: number | null) {
  await q("insert into inbound_lead_log (source, payload, lead_id) values ($1,$2::text::jsonb,$3)", [
    source.slice(0, 40), JSON.stringify(payload ?? {}), leadId,
  ]);
}
