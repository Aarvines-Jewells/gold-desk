import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { AlertBanners } from "@/components/AlertBanners";
import { listAlerts, refreshAlerts } from "@/lib/alerts";
import { syncBooks } from "@/lib/postings";
import { deskNumbers } from "@/lib/os-data";
import { getCompliance } from "@/lib/data";
import { query } from "@/lib/db";
import { inr } from "@/lib/format";
import { viewStoreId } from "@/lib/scope";

export default async function DeskPage() {
  const user = await requireUser(["owner", "manager", "accountant", "area_manager", "treasury"]);
  await syncBooks();
  await refreshAlerts();
  const view = await viewStoreId(user);
  const alerts = await listAlerts(view);
  const [d, policy] = await Promise.all([deskNumbers(view), getCompliance()]);
  const monthCash = await query<{ phone: string; cash: number }>(
    `select t.phone, coalesce(sum(p.amount), 0)::int as cash
       from payments p join tickets t on t.id = p.ticket_id
      where p.mode = 'cash' and p.reversed_at is null
        and (p.paid_at at time zone 'Asia/Kolkata') >= date_trunc('month', (now() at time zone 'Asia/Kolkata'))
        and ($1::int is null or t.store_id = $1)
      group by t.phone`,
    [view],
  );
  const monthTotal = monthCash.reduce((s, r) => s + r.cash, 0);
  const hot = monthCash.filter((r) => r.cash >= policy.pmlaWarn);
  if (user.role === "owner") {
    for (const h of hot) {
      const title = h.cash >= policy.pmlaAlert ? `Monthly cash alert ending ${h.phone.slice(-4)}` : `Monthly cash warning ending ${h.phone.slice(-4)}`;
      const [seen] = await query("select 1 from notifications where title = $1 and created_at >= date_trunc('month', now())", [title]);
      if (!seen) await query(
        "insert into notifications (user_id, title, body, href) values ($1,$2,$3,'/app/desk')",
        [user.id, title, `Cash paid this month is Rs ${h.cash.toLocaleString("en-IN")}. This is a reminder for you, not a message to the seller.`],
      );
    }
  }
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
    ["Cash paid this month", inr(monthTotal)],
    ["Bank book", inr(d.bank)],
    ["Leads this month", String(d.leads)],
    ["Won this month", d.leads ? `${d.won} (${Math.round((d.won / d.leads) * 100)}%)` : "0"],
  ];
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Today</h1>
      <p className="mb-4 text-sm text-stone-600">{view ? "This store" : "All stores"} · {d.day}. Margin is what the quote kept before melt loss, refining and expenses. The books page has the profit after those.</p>
      <AlertBanners alerts={alerts} />
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {cards.map(([label, value]) => (
          <li key={label} className="card p-3">
            <p className="text-xs text-stone-500">{label}</p>
            <p className="text-lg font-semibold tabular-nums">{value}</p>
          </li>
        ))}
      </ul>
      {hot.length > 0 && user.role !== "accountant" && (
        <section className="card mt-4 text-sm">
          <h2 className="mb-1 font-semibold">Monthly cash above the reminder</h2>
          <ul>{hot.map((h) => <li key={h.phone}>Number ending {h.phone.slice(-4)} · {inr(h.cash)}{h.cash >= policy.pmlaAlert ? " · at the higher reminder" : ""}</li>)}</ul>
          <p className="mt-1 text-xs text-stone-500">A reminder for the owner. It is not shown to the seller, and it is not a filing by itself. Ask your CA whether cash paid out counts.</p>
        </section>
      )}
      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link className="btn" href="/app/day">Open or close the day</Link>
        <Link className="btn-ghost" href="/app/books">Books</Link>
        <Link className="btn-ghost" href="/app/dispatch">Dispatch</Link>
      </div>
    </>
  );
}
