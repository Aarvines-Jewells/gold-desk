import "server-only";
import { getBrand, latestSnapshot } from "./data";
import { query } from "./db";
import { defaultStoreId } from "./scope";
import { when } from "./format";
import { bandPayoutPerGram, configForSlab, slabLabel } from "./pricing";

export type PublicStore = {
  code: string; name: string; address: string; city: string; pincode: string; phone: string; hours: string;
};

export type BoardRates = {
  brandName: string;
  legalName: string;
  phone: string;
  address: string;
  marketRate: number;
  /** Formatted on the server so every browser shows the same text. */
  updatedLabel: string;
  rows: { karat: number; fineness: number; perGram: number }[];
  /** Brackets by pure gold in one visit, smallest first. `perGram` lines up with `rows`. Null when one rate applies to all. */
  slabs: { from: number; label: string; pay: number; perGram: number[] }[] | null;
  payouts: { karat: number; perGram: number }[];
  stores: PublicStore[];
};

export type Board = BoardRates | null;

export async function publicStores(): Promise<PublicStore[]> {
  return query<PublicStore>(
    `select code, name, address, city, pincode, phone, coalesce(hours, '') as hours
       from stores where active and is_test = false order by is_test, name`,
  );
}

/** What the public may see: computed payouts only, never the rules behind them. */
export async function getBoard(): Promise<Board> {
  const [snap, brand, stores] = await Promise.all([
    defaultStoreId().then((id) => latestSnapshot(id)), getBrand(), publicStores(),
  ]);
  if (!snap) return null;
  const bands = snap.config.bands.filter((b) => b.visible).sort((a, b) => b.fineness - a.fineness);
  const slabs = snap.config.slabs ?? [];
  const rows = bands.map((b) => ({ karat: b.karat, fineness: b.fineness, perGram: bandPayoutPerGram(configForSlab(snap.config, 0), b) }));
  return {
    brandName: brand.brandName,
    legalName: brand.legalName,
    phone: brand.phone,
    address: brand.address,
    marketRate: snap.config.marketRate,
    updatedLabel: when(snap.created_at),
    // With brackets, the plain rows show the first bracket: the least anyone is paid.
    rows,
    slabs: slabs.length === 0 ? null : slabs.map((s, i) => ({
      from: s.from, label: slabLabel(snap.config, i), pay: Math.round((100 - s.keep) * 100) / 100,
      perGram: bands.map((b) => bandPayoutPerGram(configForSlab(snap.config, i), b)),
    })),
    payouts: rows.filter((r) => r.karat === 24 || r.karat === 22 || r.karat === 18).map((r) => ({ karat: r.karat, perGram: r.perGram })),
    stores,
  };
}
