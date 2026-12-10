import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { syncBooks } from "@/lib/postings";
import { deskNumbers } from "@/lib/os-data";
import { inr } from "@/lib/format";
import { viewStoreId } from "@/lib/scope";

export default async function DeskPage() {
  const user = await requireUser(["owner", "manager", "accountant"]);
  await syncBooks();
  const view = await viewStoreId(user);
  const d = await deskNumbers(view);
  const owner = user.role === "owner";
  const cards: [string, string][] = [
    ["Pure gold today", `${d.todayGrams.toFixed(3)} g`],
    ["Pure gold this month", `${d.monthGrams.toFixed(3)} g`],
    ["Paid out today", inr(d.todayPayout)],
    ["Paid out this month", inr(d.monthPayout)],
    ...(owner ? [["Margin today", inr(d.todayMargin)] as [string, string], ["Margin this month", inr(d.monthMargin)] as [string, string]] : []),
    ["Melt gap today", inr(d.todayMeltLoss)],
    ["Melt gap this month", inr(d.monthMeltLoss)],
    ["Gold in hand", `${d.inHand.toFixed(3)} g`],
    ["Out with the refiner", `${d.dispatched.toFixed(3)} g`],
    ["Receivable (quoted)", inr(d.receivable)],
    ["Cash book", inr(d.cash)],
    ["Bank book", inr(d.bank)],
    ["Leads this month", String(d.leads)],
    ["Won this month", d.leads ? `${d.won} (${Math.round((d.won / d.leads) * 100)}%)` : "0"],
  ];
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Today</h1>
      <p className="mb-4 text-sm text-stone-600">{view ? "This store" : "All stores"} · {d.day}. Margin is what the quote kept before melt loss, refining and expenses. The books page has the profit after those.</p>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {cards.map(([label, value]) => (
          <li key={label} className="card p-3">
            <p className="text-xs text-stone-500">{label}</p>
            <p className="text-lg font-semibold tabular-nums">{value}</p>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link className="btn" href="/app/day">Open or close the day</Link>
        <Link className="btn-ghost" href="/app/books">Books</Link>
        <Link className="btn-ghost" href="/app/dispatch">Dispatch</Link>
      </div>
    </>
  );
}
