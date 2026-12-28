import "server-only";
import { query } from "./db";
import type { ConversionRow } from "./conversions";

export async function loadSignedConversions(storeId: number | null): Promise<ConversionRow[]> {
  const rows = await query<{
    gclid: string; gbraid: string; wbraid: string; fbclid: string; phone: string;
    signed_at: Date; value: number; ticket: string; channel: string;
  }>(
    `select l.gclid, l.gbraid, l.wbraid, l.fbclid, l.phone, t.signed_at, t.total as value, t.number as ticket, l.channel
       from leads l
       join tickets t on t.id = l.ticket_id
      where t.status = 'signed' and t.signed_at is not null
        and ($1::int is null or l.store_id = $1)
      order by t.signed_at`,
    [storeId],
  );
  return rows.map((r) => ({
    gclid: r.gclid, gbraid: r.gbraid, wbraid: r.wbraid, fbclid: r.fbclid, phone: r.phone,
    signedAt: r.signed_at, value: Number(r.value ?? 0), ticket: r.ticket, channel: r.channel,
  }));
}
