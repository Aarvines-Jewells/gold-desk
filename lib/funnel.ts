import { funnelChannel } from "./channels.ts";

export type FunnelFact = {
  channel: string;
  source: string;
  answered: boolean;
  booked: boolean;
  signed: boolean;
  payout: number;
  margin: number;
  spend: number;
};

export type FunnelRow = {
  channel: string;
  leads: number;
  callsAnswered: number;
  visitsBooked: number;
  ticketsSigned: number;
  payout: number;
  margin: number;
  spend: number;
  cpl: number | null;
  cpa: number | null;
};

export function buildFunnel(facts: FunnelFact[]): FunnelRow[] {
  const map = new Map<string, FunnelRow>();
  for (const f of facts) {
    const channel = funnelChannel(f.channel, f.source);
    const row = map.get(channel) ?? {
      channel, leads: 0, callsAnswered: 0, visitsBooked: 0, ticketsSigned: 0, payout: 0, margin: 0, spend: 0, cpl: null, cpa: null,
    };
    row.leads += 1;
    if (f.answered) row.callsAnswered += 1;
    if (f.booked) row.visitsBooked += 1;
    if (f.signed) {
      row.ticketsSigned += 1;
      row.payout += f.payout;
      row.margin += f.margin;
    }
    row.spend += f.spend;
    map.set(channel, row);
  }
  return [...map.values()].map((r) => ({
    ...r,
    spend: Math.round(r.spend * 100) / 100,
    payout: Math.round(r.payout),
    margin: Math.round(r.margin),
    cpl: r.leads > 0 && r.spend > 0 ? Math.round(r.spend / r.leads) : null,
    cpa: r.ticketsSigned > 0 && r.spend > 0 ? Math.round(r.spend / r.ticketsSigned) : null,
  })).sort((a, b) => b.leads - a.leads);
}
