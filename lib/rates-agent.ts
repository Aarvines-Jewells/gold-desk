export type AgentBoard = {
  brandName: string;
  legalName: string;
  phone: string;
  marketRate: number;
  updatedLabel: string;
  rows: { karat: number; fineness: number; perGram: number }[];
  slabs: { from: number; label: string; pay: number; perGram: number[] }[] | null;
} | null;

export type AgentStore = {
  code: string;
  name: string;
  address: string;
  city: string;
  pincode: string;
  phone: string;
  hours: string;
};

export function agentRatesPayload(board: AgentBoard, stores: AgentStore[]) {
  const karat = (n: number) => board?.rows.find((r) => r.karat === n)?.perGram ?? null;
  return {
    ...(board ?? {}),
    published: Boolean(board),
    stores,
    karat_rates: { k24: karat(24), k22: karat(22), k18: karat(18) },
    payout_slabs: board?.slabs ?? null,
    updatedLabel: board?.updatedLabel ?? null,
  };
}
