import { Notice } from "@/components/Notice";
import { RatesEditor } from "@/components/RatesEditor";
import { requireUser } from "@/lib/auth";
import { latestSnapshot } from "@/lib/data";
import { listStores, viewStoreId, writeStoreId } from "@/lib/scope";
import { when } from "@/lib/format";
import { DEFAULT_BANDS, type RateConfig } from "@/lib/pricing";

export default async function RatesPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const user = await requireUser(["owner"]);
  const [stores, view] = await Promise.all([listStores(), viewStoreId(user)]);
  const storeId = view ?? await writeStoreId(user);
  const [{ saved }, snap] = await Promise.all([searchParams, latestSnapshot(storeId)]);
  const initial: RateConfig = snap?.config ?? { marketRate: 0, global: { mode: "percent", value: 95 }, bands: DEFAULT_BANDS };
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Payout rates</h1>
      <p className="mb-4 text-sm text-stone-600">
        {snap ? `Last published ${when(snap.created_at)} by ${snap.created_by_name}.` : "Nothing is published yet. Enter today's 24K rate and your rules, then publish."}
      </p>
      <Notice saved={saved} />
      <RatesEditor key={`${snap?.id ?? 0}-${storeId}`} initial={initial} stores={stores.map((s) => ({ id: s.id, name: s.name }))} storeId={storeId} />
    </>
  );
}
