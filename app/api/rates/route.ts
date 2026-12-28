import { getBoard, publicStores } from "@/lib/board";
import { getBrand } from "@/lib/data";

export const dynamic = "force-dynamic";

/** Public payout board, plus store hours and 24/22/18K figures for the calling agent. */
export async function GET() {
  const [board, stores, brand] = await Promise.all([getBoard(), publicStores(), getBrand()]);
  if (!board) {
    return Response.json({
      brandName: brand.brandName,
      legalName: brand.legalName,
      phone: brand.phone,
      address: brand.address,
      marketRate: null,
      updatedLabel: "",
      rows: [],
      slabs: null,
      payouts: [],
      stores,
    }, { headers: { "Cache-Control": "no-store" } });
  }
  return Response.json(board, { headers: { "Cache-Control": "no-store" } });
}
