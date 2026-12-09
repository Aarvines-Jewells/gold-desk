import "server-only";
import { getBrand, latestSnapshot } from "./data";
import { when } from "./format";
import { bandPayoutPerGram } from "./pricing";

export type Board = {
  brandName: string;
  legalName: string;
  phone: string;
  marketRate: number;
  /** Formatted on the server so every browser shows the same text. */
  updatedLabel: string;
  rows: { karat: number; fineness: number; perGram: number }[];
} | null;

/** What the public may see: computed payouts only, never the rules behind them. */
export async function getBoard(): Promise<Board> {
  const [snap, brand] = await Promise.all([latestSnapshot(), getBrand()]);
  if (!snap) return null;
  return {
    brandName: brand.brandName,
    legalName: brand.legalName,
    phone: brand.phone,
    marketRate: snap.config.marketRate,
    updatedLabel: when(snap.created_at),
    rows: snap.config.bands
      .filter((b) => b.visible)
      .sort((a, b) => b.fineness - a.fineness)
      .map((b) => ({ karat: b.karat, fineness: b.fineness, perGram: bandPayoutPerGram(snap.config, b) })),
  };
}
