import { phoneKey } from "./rules.ts";
import type { Query } from "./query.ts";

/** Last 10 digits when the number is long enough, otherwise the digits we have. */
export function dialKey(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export type TrackingHit = {
  id: number;
  phone: string;
  store_id: number;
  channel: string;
  campaign_label: string;
};

export async function lookupTrackingNumber(q: Query, dialled: string): Promise<TrackingHit | null> {
  const key = dialKey(dialled);
  if (!key) return null;
  const [row] = await q<TrackingHit>(
    `select id, phone, store_id, channel, campaign_label
       from tracking_numbers
      where active and phone = $1
      limit 1`,
    [key],
  );
  return row ?? null;
}

export function callerPhone(raw: string): string {
  return phoneKey(raw);
}
