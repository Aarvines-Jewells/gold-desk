/** Decides the morning gold pickup. Pure: the database job and the tests both use this. */

export type PickupStore = {
  storeId: number;
  name: string;
  /** Pure grams in open lots plus paid gold not yet lotted. */
  fineGrams: number;
  lotIds: number[];
  looseGrams: number;
};

export type PickupStaff = {
  id: number;
  name: string;
  storeId: number | null;
  role: string;
  /** "runner" is the person who collects gold. */
  duty: string;
  active: boolean;
  email: string;
  phone: string;
};

export type PickupJob = {
  storeId: number;
  storeName: string;
  assigneeId: number | null;
  assigneeName: string | null;
  assigneeEmail: string;
  assigneePhone: string;
  lotIds: number[];
  fineGrams: number;
  looseGrams: number;
  title: string;
  body: string;
};

export function planPickups(stores: PickupStore[], staff: PickupStaff[]): PickupJob[] {
  return stores.filter((s) => s.fineGrams > 0.0005).map((s) => {
    const atStore = staff.filter((u) => u.active && u.storeId === s.storeId);
    const runner = atStore.find((u) => u.duty === "runner")
      ?? atStore.find((u) => u.role === "manager")
      ?? atStore.find((u) => u.role === "field")
      ?? atStore[0]
      ?? null;
    const lotNote = s.lotIds.length > 0 ? `${s.lotIds.length} open lot${s.lotIds.length === 1 ? "" : "s"}` : "no open lot yet";
    const loose = s.looseGrams > 0.0005
      ? ` ${s.looseGrams.toFixed(3)} g is paid but not in a lot yet: lot it before the runner leaves.`
      : "";
    return {
      storeId: s.storeId,
      storeName: s.name,
      assigneeId: runner?.id ?? null,
      assigneeName: runner?.name ?? null,
      assigneeEmail: runner?.email ?? "",
      assigneePhone: runner?.phone ?? "",
      lotIds: s.lotIds,
      fineGrams: s.fineGrams,
      looseGrams: s.looseGrams,
      title: `Collect gold at ${s.name}`,
      body: `${s.fineGrams.toFixed(3)} g pure gold is ready at ${s.name} (${lotNote}).${loose} Collect it, sign the hand-over, and deliver it to the refiner or dealer.`,
    };
  });
}

export type PickupState = { ranOn: string | null; jobs: PickupJob[] };

/** A second run on the same India date creates nothing. */
export function commitPickup(state: PickupState, day: string, jobs: PickupJob[]): { state: PickupState; created: number } {
  if (state.ranOn === day) return { state, created: 0 };
  return { state: { ranOn: day, jobs }, created: jobs.length };
}
