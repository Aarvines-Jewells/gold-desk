import Link from "next/link";
import { Notice } from "@/components/Notice";
import { requireUser } from "@/lib/auth";
import { listStores } from "@/lib/scope";

export default async function StoresPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireUser(["owner"]);
  const { saved, error } = await searchParams;
  const stores = await listStores(true);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">Stores</h1>
        <Link className="btn" href="/app/stores/new">Launch a store</Link>
      </div>
      <Notice saved={saved} error={error} />
      <ul className="space-y-2">
        {stores.map((s) => (
          <li key={s.id} className="card">
            <p className="font-semibold">{s.is_test ? "TEST · " : ""}{s.name}</p>
            <p className="text-sm text-stone-600">{s.code} · {s.city || "No city"} {s.pincode} · {s.gstin || "GSTIN not set"} · vouchers {s.voucher_prefix}</p>
            <p className="text-sm text-stone-600">{s.address}</p>
            {!s.active && <p className="text-sm text-red-700">Inactive</p>}
          </li>
        ))}
      </ul>
    </>
  );
}
