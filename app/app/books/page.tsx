import Link from "next/link";
import { importStatement } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { matchBankRows } from "@/lib/bankcsv";
import { query } from "@/lib/db";
import { inr2 } from "@/lib/format";
import { bookEntries, booksOf, journalLines } from "@/lib/os-data";
import { syncBooks } from "@/lib/postings";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";

const VIEWS = ["trial", "pl", "bs", "cash", "bank", "day", "gst"] as const;

export default async function BooksPage({ searchParams }: { searchParams: Promise<{ view?: string; from?: string; to?: string; ticket?: string; lot?: string; error?: string; saved?: string }> }) {
  const user = await requireUser(["owner", "manager", "accountant"]);
  const sp = await searchParams;
  await syncBooks();
  const view = (VIEWS as readonly string[]).includes(sp.view ?? "") ? sp.view! : "pl";
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : todayIST();
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : to.slice(0, 8) + "01";
  const storeId = await viewStoreId(user);
  const ticket = Number(sp.ticket) || null;
  const lot = Number(sp.lot) || null;
  const position = view === "bs" || view === "trial";
  const lines = await journalLines({ from, to, storeId, ticket, lot, until: position });
  const books = booksOf(lines);
  const entries = view === "day" || view === "cash" || view === "bank" ? await bookEntries(from, to, storeId) : [];
  const filtered = entries.filter((e) => view === "day" || (view === "cash" && e.name.toLowerCase().includes("cash")) || (view === "bank" && e.name.toLowerCase().includes("bank")));
  const q = `from=${from}&to=${to}`;
  const sales = view === "gst" ? await query<{ number: string; day: string; buyer_name: string; buyer_gstin: string | null; hsn: string; taxable: number; gst: number; total: number; type: string }>(
    `select number, to_char(created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, buyer_name, buyer_gstin, hsn,
            taxable::float8 as taxable, (cgst+sgst+igst)::float8 as gst, total::float8 as total, type
       from invoices where status = 'issued' and (created_at at time zone 'Asia/Kolkata')::date between $1::date and $2::date
         and (($3::int is null and coalesce((select is_test from stores where id = invoices.store_id), false) = false) or store_id = $3) order by id`,
    [from, to, storeId],
  ) : [];
  const statement = view === "bank" ? await query<{ line_date: string; narration: string; amount: number; utr: string }>(
    "select line_date::text, narration, amount::float8 as amount, utr from bank_lines order by id desc limit 40",
  ) : [];
  const bookRefs = await query<{ utr: string; amount: number }>(
    `select utr, amount::float8 as amount from payments where utr is not null and reversed_at is null
     union all select utr, received::float8 from settlements where utr is not null`,
  );
  const matched = matchBankRows(statement.map((s) => ({ date: s.line_date, narration: s.narration, amount: Number(s.amount), utr: s.utr })), bookRefs.map((b) => ({ utr: b.utr, amount: Number(b.amount) })));
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Books</h1>
      <p className="mb-3 text-sm text-stone-600">Every purchase, payout, melt gap, dispatch, sale, settlement and expense posts a journal. Debits equal credits on each one. Purchases from individuals carry no GST. Melted-gold sales carry GST on the full value. TDS and TCS need your CA before filing.</p>
      <Notice error={sp.error} saved={sp.saved} />
      <nav className="mb-3 flex gap-2 overflow-x-auto text-sm">
        {VIEWS.map((v) => (
          <Link key={v} href={`/app/books?view=${v}&${q}`} className={`whitespace-nowrap rounded-full px-3 py-1 ${view === v ? "bg-amber-700 text-white" : "bg-stone-100"}`}>
            {v === "pl" ? "P&L" : v === "bs" ? "Balance sheet" : v === "trial" ? "Trial balance" : v === "gst" ? "GST" : v === "day" ? "Day book" : v === "cash" ? "Cash book" : "Bank"}
          </Link>
        ))}
      </nav>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="view" value={view} />
        <label className="text-xs">From<input className="input" type="date" name="from" defaultValue={from} /></label>
        <label className="text-xs">To<input className="input" type="date" name="to" defaultValue={to} /></label>
        <label className="text-xs">Ticket id<input className="input w-24" name="ticket" defaultValue={sp.ticket ?? ""} /></label>
        <label className="text-xs">Lot id<input className="input w-24" name="lot" defaultValue={sp.lot ?? ""} /></label>
        <button className="btn-ghost">Show</button>
      </form>
      <p className="mb-3 flex flex-wrap gap-3 text-sm">
        <a className="text-amber-800 underline" href={`/app/books/export?kind=tally&${q}`}>Tally XML</a>
        <a className="text-amber-800 underline" href={`/app/books/export?kind=zoho&${q}`}>Zoho CSV</a>
        <a className="text-amber-800 underline" href={`/app/books/export?kind=gstr&${q}`}>GSTR sales</a>
      </p>
      {(view === "pl") && (
        <section className="card text-sm">
          <h2 className="mb-2 font-semibold">Profit {from} to {to}</h2>
          {books.pnl.income.map((r) => <p key={r.name} className="flex justify-between gap-3"><span>{r.name}</span><span className="tabular-nums">{inr2(r.amount)}</span></p>)}
          {books.pnl.expense.map((r) => <p key={r.name} className="flex justify-between gap-3"><span>{r.name}</span><span className="tabular-nums">{inr2(r.amount)}</span></p>)}
          <p className="mt-2 flex justify-between border-t border-stone-200 pt-2 font-semibold"><span>Profit</span><span className="tabular-nums">{inr2(books.pnl.profit)}</span></p>
        </section>
      )}
      {view === "trial" && (
        <section className="card text-sm">
          <p className="mb-2">Up to {to}. {books.tb.balanced ? "The trial balance agrees." : "The trial balance does not agree."}</p>
          {books.tb.rows.map((r) => (
            <p key={r.key} className="flex justify-between gap-2 border-b border-stone-100 py-1">
              <span>{r.code} {r.name}</span>
              <span className="tabular-nums">{r.debit ? inr2(r.debit) + " Dr" : inr2(r.credit) + " Cr"}</span>
            </p>
          ))}
        </section>
      )}
      {view === "bs" && (
        <section className="card text-sm">
          <p className="mb-2">Position up to {to}. {books.bs.balanced ? "Assets equal liabilities and capital." : "Out of balance."}</p>
          <h2 className="font-semibold">Assets {inr2(books.bs.assetTotal)}</h2>
          {books.bs.assets.map((r) => <p key={r.name} className="flex justify-between"><span>{r.name}</span><span className="tabular-nums">{inr2(r.amount)}</span></p>)}
          <h2 className="mt-2 font-semibold">Liabilities {inr2(books.bs.liabilityTotal)}</h2>
          {books.bs.liabilities.map((r) => <p key={r.name} className="flex justify-between"><span>{r.name}</span><span className="tabular-nums">{inr2(r.amount)}</span></p>)}
          <h2 className="mt-2 font-semibold">Capital {inr2(books.bs.equityTotal)}</h2>
          {books.bs.equity.map((r) => <p key={r.name} className="flex justify-between"><span>{r.name}</span><span className="tabular-nums">{inr2(r.amount)}</span></p>)}
        </section>
      )}
      {(view === "day" || view === "cash" || view === "bank") && (
        <ul className="space-y-1 text-sm">
          {filtered.map((e, i) => (
            <li key={i} className="card flex justify-between gap-2 py-2">
              <span>{e.entry_date} · {e.name}<span className="block text-xs text-stone-500">{e.memo}</span></span>
              <span className="tabular-nums">{e.debit ? inr2(Number(e.debit)) + " Dr" : inr2(Number(e.credit)) + " Cr"}</span>
            </li>
          ))}
          {filtered.length === 0 && <li className="card text-stone-500">Nothing in this book for these dates.</li>}
        </ul>
      )}
      {view === "bank" && (
        <section className="mt-4">
          <h2 className="mb-2 font-semibold">Statement lines</h2>
          <ul className="mb-3 space-y-1 text-sm">
            {matched.map((m, i) => (
              <li key={i} className="card py-2">{m.row.date} · {m.row.narration || m.row.utr} · {inr2(m.row.amount)} · {m.status}</li>
            ))}
          </ul>
          <form action={importStatement} className="card space-y-2">
            <label className="label" htmlFor="csv">Paste a bank CSV (date, narration, amount or debit/credit, UTR)</label>
            <textarea className="input min-h-28 font-mono text-xs" id="csv" name="csv" required />
            <SubmitButton className="btn" pendingText="Importing…">Import</SubmitButton>
          </form>
        </section>
      )}
      {view === "gst" && (
        <section className="card text-sm">
          <p className="mb-2">GST on sales in the books: {inr2(books.gst)}. Purchases from individuals are not a supply, so they are not here.</p>
          {sales.map((s) => (
            <p key={s.number} className="flex justify-between gap-2 border-b border-stone-100 py-1">
              <span>{s.number} · {s.type === "exchange" ? "Exchange" : "Bullion"} · {s.buyer_name}</span>
              <span className="tabular-nums">{inr2(Number(s.taxable))} + {inr2(Number(s.gst))}</span>
            </p>
          ))}
        </section>
      )}
    </>
  );
}
