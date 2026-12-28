import Link from "next/link";
import { issueToken, setTokenStatus } from "@/app/hq";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { todayIST } from "@/lib/rules";
import { getStore, viewStoreId, writeStoreId } from "@/lib/scope";

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const user = await requireUser();
  const { saved } = await searchParams;
  const storeId = (await viewStoreId(user)) ?? await writeStoreId(user);
  const store = await getStore(storeId);
  const tokens = await query<{ id: number; token: number; name: string; status: string }>(
    "select id, token, name, status from queue_tokens where store_id = $1 and day = $2::date order by token",
    [storeId, todayIST()],
  );
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Counter queue</h1>
      <p className="mb-4 text-sm text-stone-600">Issue a token and open the customer display. <Link className="underline" href={`/q/${store?.code ?? "GGN"}`}>Open display</Link></p>
      <Notice saved={saved} />
      <form action={issueToken} className="card mb-4 grid gap-2 sm:grid-cols-3">
        <input className="input" name="name" placeholder="Name" />
        <input className="input" name="phone" placeholder="Mobile" />
        <SubmitButton className="btn" pendingText="Saving…">Issue token</SubmitButton>
      </form>
      <ul className="space-y-2 text-sm">
        {tokens.map((t) => (
          <li key={t.id} className="card flex items-center justify-between gap-2">
            <span className="text-lg font-bold">{t.token}</span>
            <span>{t.name || "Walk-in"} · {t.status}</span>
            <form action={setTokenStatus} className="flex gap-1">
              <input type="hidden" name="id" value={t.id} />
              <button className="btn-ghost" name="status" value="serving">Call</button>
              <button className="btn-ghost" name="status" value="done">Done</button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
