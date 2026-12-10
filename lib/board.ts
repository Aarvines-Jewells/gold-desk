import "server-only";
import { getBrand, latestSnapshot } from "./data";
import { defaultStoreId } from "./scope";
import { when } from "./format";
import { bandPayoutPerGram, configForSlab, slabLabel } from "./pricing";

export type Board = {
  brandName: string;
  legalName: string;
  phone: string;
  marketRate: number;
  /** Formatted on the server so every browser shows the same text. */
  updatedLabel: string;
  rows: { karat: number; fineness: number; perGram: number }[];
  /** Brackets by pure gold in one visit, smallest first. `perGram` lines up with `rows`. Null when one rate applies to all. */
  slabs: { from: number; label: string; pay: number; perGram: number[] }[] | null;
} | null;

/** What the public may see: computed payouts only, never the rules behind them. */
export async function getBoard(): Promise<Board> {
  const [snap, brand] = await Promise.all([defaultStoreId().then((id) => latestSnapshot(id)), getBrand()]);
  if (!snap) return null;
  const bands = snap.config.bands.filter((b) => b.visible).sort((a, b) => b.fineness - a.fineness);
  const slabs = snap.config.slabs ?? [];
  return {
    brandName: brand.brandName,
    legalName: brand.legalName,
    phone: brand.phone,
    marketRate: snap.config.marketRate,
    updatedLabel: when(snap.created_at),
    // With brackets, the plain rows show the first bracket: the least anyone is paid.
    rows: bands.map((b) => ({ karat: b.karat, fineness: b.fineness, perGram: bandPayoutPerGram(configForSlab(snap.config, 0), b) })),
    slabs: slabs.length === 0 ? null : slabs.map((s, i) => ({
      from: s.from, label: slabLabel(snap.config, i), pay: Math.round((100 - s.keep) * 100) / 100,
      perGram: bands.map((b) => bandPayoutPerGram(configForSlab(snap.config, i), b)),
    })),
  };
}
