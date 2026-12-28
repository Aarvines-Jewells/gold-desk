import type { Query } from "./query.ts";
import { followupDue, quoteLooksUnbooked, reviewBody, type FollowupKind } from "./followup-rules.ts";

type Rule = { kind: FollowupKind; enabled: boolean; delay_hours: number; template: string };

async function rules(q: Query): Promise<Map<FollowupKind, Rule>> {
  const rows = await q<Rule>("select kind, enabled, delay_hours, template from followup_rules");
  return new Map(rows.map((r) => [r.kind, r]));
}

async function enqueue(q: Query, row: {
  storeId: number | null; leadId?: number | null; ticketId?: number | null; callId?: number | null;
  appointmentId?: number | null; kind: FollowupKind; phone: string; body: string; dueAt: Date;
}) {
  await q(
    `insert into followup_queue (store_id, lead_id, ticket_id, call_id, appointment_id, kind, phone, body, due_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict do nothing`,
    [row.storeId, row.leadId ?? null, row.ticketId ?? null, row.callId ?? null, row.appointmentId ?? null,
      row.kind, row.phone, row.body.slice(0, 500), row.dueAt.toISOString()],
  );
}

/** Builds queued WhatsApp follow-ups from missed calls, quotes, no-shows and paid tickets. */
export async function refreshFollowupQueue(q: Query, now = new Date()) {
  const map = await rules(q);

  const missed = map.get("missed_call");
  if (missed?.enabled) {
    const calls = await q<{ id: number; lead_id: number | null; store_id: number | null; from_number: string; created_at: Date }>(
      `select id, lead_id, store_id, from_number, created_at from call_logs
        where outcome = 'missed' and created_at > now() - interval '7 days'`,
    );
    for (const c of calls) {
      if (!followupDue(c.created_at, missed.delay_hours, now)) continue;
      const phone = c.from_number.replace(/\D/g, "").slice(-10);
      if (phone.length !== 10) continue;
      await enqueue(q, {
        storeId: c.store_id, leadId: c.lead_id, callId: c.id, kind: "missed_call",
        phone, body: missed.template, dueAt: new Date(new Date(c.created_at).getTime() + missed.delay_hours * 3_600_000),
      });
    }
  }

  const quote = map.get("unbooked_quote");
  if (quote?.enabled) {
    const leads = await q<{ id: number; store_id: number; phone: string; status: string; notes: string; created_at: Date; booked: boolean }>(
      `select l.id, l.store_id, l.phone, l.status, l.notes, l.created_at,
              exists (select 1 from appointments a where a.lead_id = l.id and a.status <> 'cancelled') as booked
         from leads l where l.created_at > now() - interval '14 days'`,
    );
    for (const l of leads) {
      if (!quoteLooksUnbooked({ status: l.status, notes: l.notes, booked: Boolean(l.booked) })) continue;
      if (!followupDue(l.created_at, quote.delay_hours, now)) continue;
      await enqueue(q, {
        storeId: l.store_id, leadId: l.id, kind: "unbooked_quote",
        phone: l.phone, body: quote.template, dueAt: new Date(new Date(l.created_at).getTime() + quote.delay_hours * 3_600_000),
      });
    }
  }

  const noshow = map.get("visit_noshow");
  if (noshow?.enabled) {
    const visits = await q<{ id: number; store_id: number; lead_id: number | null; phone: string; slot_at: Date }>(
      `select id, store_id, lead_id, phone, slot_at from appointments
        where status = 'booked' and slot_at < now() and slot_at > now() - interval '7 days'`,
    );
    for (const v of visits) {
      if (!followupDue(v.slot_at, noshow.delay_hours, now)) continue;
      await enqueue(q, {
        storeId: v.store_id, leadId: v.lead_id, appointmentId: v.id, kind: "visit_noshow",
        phone: v.phone, body: noshow.template, dueAt: new Date(new Date(v.slot_at).getTime() + noshow.delay_hours * 3_600_000),
      });
    }
  }

  const review = map.get("review_request");
  if (review?.enabled) {
    const tickets = await q<{ id: number; store_id: number; phone: string; signed_at: Date; url: string }>(
      `select t.id, t.store_id, t.phone, t.signed_at, coalesce(s.google_review_url, '') as url
         from tickets t join stores s on s.id = t.store_id
        where t.status = 'signed' and t.signed_at > now() - interval '7 days'
          and (select coalesce(sum(amount),0) from payments p where p.ticket_id = t.id and p.reversed_at is null) >= t.total`,
    );
    for (const t of tickets) {
      if (!followupDue(t.signed_at, review.delay_hours, now)) continue;
      await enqueue(q, {
        storeId: t.store_id, ticketId: t.id, kind: "review_request",
        phone: t.phone, body: reviewBody(review.template, t.url),
        dueAt: new Date(new Date(t.signed_at).getTime() + review.delay_hours * 3_600_000),
      });
    }
  }
}

export async function logLeadMessage(q: Query, m: {
  leadId: number; storeId: number | null; direction: "inbound" | "outbound"; channel: string; body: string;
  externalId?: string; userId?: number | null;
}) {
  if (!m.body.trim()) return;
  await q(
    `insert into lead_messages (lead_id, store_id, direction, channel, body, external_id, user_id)
     values ($1,$2,$3,$4,$5,$6,$7)`,
    [m.leadId, m.storeId, m.direction, m.channel.slice(0, 40), m.body.slice(0, 2000), (m.externalId ?? "").slice(0, 80), m.userId ?? null],
  );
}
