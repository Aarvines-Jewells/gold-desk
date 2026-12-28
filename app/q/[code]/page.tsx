import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";

export const dynamic = "force-dynamic";

export default async function QueueDisplay({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [store] = await query<{ id: number; name: string }>("select id, name from stores where code = $1", [code.toUpperCase()]);
  const tokens = store
    ? await query<{ token: number; status: string }>("select token, status from queue_tokens where store_id = $1 and day = $2::date order by token", [store.id, todayIST()])
    : [];
  const serving = tokens.find((t) => t.status === "serving");
  const waiting = tokens.filter((t) => t.status === "waiting");
  return (
    <main className="mx-auto min-h-screen max-w-lg p-6 text-center">
      <h1 className="text-2xl font-bold text-amber-800">{store?.name ?? "Queue"}</h1>
      <p className="mt-8 text-sm uppercase tracking-wide text-stone-500">Now serving</p>
      <p className="text-7xl font-bold tabular-nums">{serving?.token ?? "—"}</p>
      <p className="mt-8 text-sm uppercase tracking-wide text-stone-500">Waiting</p>
      <p className="mt-2 text-2xl tabular-nums">{waiting.map((t) => t.token).join(" · ") || "None"}</p>
    </main>
  );
}
