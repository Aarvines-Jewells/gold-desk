"use client";

import { usePathname } from "next/navigation";
import { setStore } from "@/app/os";

/** Picks the store the rest of the app is looking at. Owners can choose every store at once. */
export function StoreSwitcher({ stores, current, owner, compact = false }: {
  stores: { id: number; name: string; is_test: boolean }[];
  current: number | null;
  owner: boolean;
  compact?: boolean;
}) {
  const path = usePathname();
  if (stores.length === 0) return null;
  return (
    <form action={setStore} className={`flex items-center gap-2 ${compact ? "" : "mb-3"}`}>
      <input type="hidden" name="back" value={path} />
      <label className="sr-only" htmlFor="store_switch">Store</label>
      <select
        id="store_switch" name="store" defaultValue={current ?? "all"}
        className={`input py-1 text-sm ${compact ? "min-h-10 max-w-[11rem] rounded-full border-amber-200 bg-amber-50 px-3 font-medium text-amber-950 sm:max-w-[14rem]" : "min-h-10"}`}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {owner && <option value="all">All stores</option>}
        {stores.map((s) => <option key={s.id} value={s.id}>{s.is_test ? "TEST · " : ""}{s.name}</option>)}
      </select>
    </form>
  );
}
