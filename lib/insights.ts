/** Customer segments, personas and channel ROI. Works from facts already on tickets. No identity numbers. */

export type CustomerFact = {
  phone: string;
  name: string;
  visits: number;
  value: number;
  items: string[];
  purities: number[];
  pincode: string;
  area: string;
  age: number | null;
  source: string;
  reason: string;
  consent: boolean;
};

export type Persona = { name: string; size: number; value: number; description: string };

export const valueBand = (n: number) => n >= 200000 ? "Rs 2 lakh and above" : n >= 50000 ? "Rs 50,000 to Rs 2 lakh" : "Under Rs 50,000";

export const ageBand = (age: number | null) =>
  age === null ? "Age not recorded" : age < 30 ? "Under 30" : age < 45 ? "30 to 44" : age < 60 ? "45 to 59" : "60 and above";

const itemWord = (items: string[]) => {
  const text = items.join(" ").toLowerCase();
  for (const w of ["chain", "bangle", "ring", "coin", "bar", "earring", "necklace", "bracelet"]) {
    if (text.includes(w)) return w + (w === "chain" || text.includes(w + "s") ? "s" : "s");
  }
  return "mixed jewellery";
};

/** Groups real customers into a few named patterns. Small groups are still shown, labelled as early. */
export function personas(customers: CustomerFact[]): Persona[] {
  const groups = new Map<string, CustomerFact[]>();
  for (const c of customers) {
    const key = [
      valueBand(c.value),
      c.visits > 1 ? "repeat" : "first visit",
      itemWord(c.items),
      c.pincode || c.area || "area not recorded",
      ageBand(c.age),
      c.source || "source not recorded",
    ].join(" | ");
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.entries()]
    .map(([key, rows]) => {
      const value = rows.reduce((s, r) => s + r.value, 0);
      const early = rows.length < 3 ? " Early pattern, from a small number of visits." : "";
      return {
        name: key,
        size: rows.length,
        value,
        description: `${rows.length} customer${rows.length === 1 ? "" : "s"}, ${valueBand(value / rows.length)} typical ticket, selling ${itemWord(rows.flatMap((r) => r.items))}.${early}`,
      };
    })
    .sort((a, b) => b.value - a.value);
}

export type ChannelRow = { channel: string; leads: number; won: number; revenue: number; spend: number };
export type ChannelRoi = ChannelRow & { cpa: number | null; revenuePerRupee: number | null; conversion: number | null };

export function channelRoi(rows: ChannelRow[]): ChannelRoi[] {
  return rows.map((r) => ({
    ...r,
    cpa: r.won > 0 ? Math.round(r.spend / r.won) : null,
    revenuePerRupee: r.spend > 0 ? Math.round((r.revenue / r.spend) * 100) / 100 : null,
    conversion: r.leads > 0 ? Math.round((r.won / r.leads) * 1000) / 10 : null,
  }));
}

/** Columns safe to send to an ad account. Consent is required. No PAN, Aadhaar, bank or photo. */
export const AUDIENCE_COLUMNS = ["phone", "name", "pincode", "value_band", "source"] as const;

export function audienceRows(customers: CustomerFact[]): Record<(typeof AUDIENCE_COLUMNS)[number], string>[] {
  return customers.filter((c) => c.consent && c.phone).map((c) => ({
    phone: c.phone,
    name: c.name,
    pincode: c.pincode,
    value_band: valueBand(c.value),
    source: c.source,
  }));
}
