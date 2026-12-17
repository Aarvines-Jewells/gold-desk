import "server-only";
import { query as defaultQuery, type Query } from "./db";
import {
  capitalFloatLines, cashKey, cashVarianceLines, dispatchLines, entryProblem, expenseLines, meltVarianceLines,
  payoutLines, purchaseLines, receiptLines, refiningLines, saleLines, type Line,
} from "./ledger";

const num = (v: unknown) => Number(v ?? 0);

async function bankKey(q: Query): Promise<string> {
  const [row] = await q<{ id: number }>("select id from bank_accounts where active order by id limit 1");
  return `bank:${row?.id ?? 1}`;
}

async function storeName(q: Query, id: number | null): Promise<string> {
  if (!id) return "";
  const [row] = await q<{ name: string }>("select name from stores where id = $1", [id]);
  return row?.name ?? "";
}

/** Posts a balanced journal once. A second call with the same source is ignored. */
export async function postJournal(q: Query, e: {
  storeId: number | null; date: string; source: string; sourceId: string; memo: string;
  userId?: number | null; refTicket?: number | null; refLot?: number | null; lines: Line[];
}) {
  const problem = entryProblem(e.lines);
  if (problem) throw new Error(`${e.source} ${e.sourceId}: ${problem}`);
  const [dup] = await q("select 1 from journals where source = $1 and source_id = $2", [e.source, e.sourceId]);
  if (dup) return;
  const accountIds: number[] = [];
  for (const l of e.lines) {
    const storeId = /^(cash|gold_unmelted|gold_melted|gold_transit|payable|receivable):/.test(l.key) ? e.storeId : null;
    const [acc] = await q<{ id: number }>(
      `insert into accounts (code, name, type, store_id, system_key) values ($1,$2,$3,$4,$5)
       on conflict (system_key) do update set name = excluded.name returning id`,
      [l.code, l.name, l.type, storeId, l.key],
    );
    accountIds.push(acc.id);
  }
  const [journal] = await q<{ id: number }>(
    `insert into journals (store_id, entry_date, source, source_id, memo, ref_ticket, ref_lot, created_by)
     values ($1,$2::date,$3,$4,$5,$6,$7,$8) returning id`,
    [e.storeId, e.date, e.source, e.sourceId, e.memo.slice(0, 300), e.refTicket ?? null, e.refLot ?? null, e.userId ?? null],
  );
  for (let i = 0; i < e.lines.length; i++) {
    const l = e.lines[i];
    await q("insert into journal_lines (journal_id, account_id, debit, credit) values ($1,$2,$3,$4)", [
      journal.id, accountIds[i], l.debit.toFixed(2), l.credit.toFixed(2),
    ]);
  }
}

export async function cashBalance(q: Query, storeId: number): Promise<number> {
  const [row] = await q<{ bal: string }>(
    `select coalesce(sum(l.debit - l.credit), 0)::float8 as bal
       from journal_lines l join accounts a on a.id = l.account_id
      where a.system_key = $1`,
    [cashKey(storeId)],
  );
  return num(row?.bal);
}

type TicketRow = {
  id: number; store_id: number; total: number; estimate_total: number | null; melted: boolean; day: string;
};
type PayRow = {
  id: number; amount: number; mode: string; ticket_id: number; store_id: number; day: string; reversed: boolean;
};

/** Fills in journals for purchases, payouts, lots, invoices, settlements and expenses that do not have one yet. */
export async function syncBooks(q: Query = defaultQuery) {
  const bank = await bankKey(q);
  const tickets = await q<TicketRow>(
    `select t.id, t.store_id, t.total, t.estimate_total, t.estimate_at is not null as melted,
            to_char(t.signed_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day
       from tickets t
      where t.status = 'signed' and t.total > 0 and t.store_id is not null
        and not exists (select 1 from journals j where j.source = 'purchase' and j.source_id = t.id::text)`,
  );
  for (const t of tickets) {
    const name = await storeName(q, t.store_id);
    await postJournal(q, {
      storeId: t.store_id, date: t.day, source: "purchase", sourceId: String(t.id),
      memo: `Purchase of ticket ${t.id}`, refTicket: t.id,
      lines: purchaseLines(t.store_id, name, t.total, t.melted ? "melted" : "unmelted"),
    });
    if (t.estimate_total && t.estimate_total !== t.total) {
      const lines = meltVarianceLines(name, t.estimate_total, t.total);
      if (lines.length > 0) {
        await postJournal(q, {
          storeId: t.store_id, date: t.day, source: "melt", sourceId: String(t.id),
          memo: `Melt variance on ticket ${t.id}`, refTicket: t.id, lines,
        });
      }
    }
  }

  const pays = await q<PayRow>(
    `select p.id, p.amount, p.mode, p.ticket_id, coalesce(p.store_id, t.store_id) as store_id,
            to_char(p.paid_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, p.reversed_at is not null as reversed
       from payments p join tickets t on t.id = p.ticket_id
      where coalesce(p.store_id, t.store_id) is not null
        and not exists (select 1 from journals j where j.source = 'payout' and j.source_id = p.id::text)`,
  );
  for (const p of pays) {
    const name = await storeName(q, p.store_id);
    const mode = p.mode === "cash" ? "cash" : p.mode === "exchange" ? "exchange" : "bank";
    await postJournal(q, {
      storeId: p.store_id, date: p.day, source: "payout", sourceId: String(p.id),
      memo: `Payout ${p.mode} on ticket ${p.ticket_id}`, refTicket: p.ticket_id,
      lines: payoutLines(p.store_id, name, p.amount, mode, bank),
    });
    if (p.reversed) {
      await postJournal(q, {
        storeId: p.store_id, date: p.day, source: "payout-reverse", sourceId: String(p.id),
        memo: `Payout reversed on ticket ${p.ticket_id}`, refTicket: p.ticket_id,
        lines: payoutLines(p.store_id, name, p.amount, mode, bank).map((l) => ({ ...l, debit: l.credit, credit: l.debit })),
      });
    }
  }
  const reversedLater = await q<PayRow>(
    `select p.id, p.amount, p.mode, p.ticket_id, coalesce(p.store_id, t.store_id) as store_id,
            to_char(coalesce(p.reversed_at, p.paid_at) at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, true as reversed
       from payments p join tickets t on t.id = p.ticket_id
      where p.reversed_at is not null
        and exists (select 1 from journals j where j.source = 'payout' and j.source_id = p.id::text)
        and not exists (select 1 from journals j where j.source = 'payout-reverse' and j.source_id = p.id::text)`,
  );
  for (const p of reversedLater) {
    const name = await storeName(q, p.store_id);
    const mode = p.mode === "cash" ? "cash" : p.mode === "exchange" ? "exchange" : "bank";
    await postJournal(q, {
      storeId: p.store_id, date: p.day, source: "payout-reverse", sourceId: String(p.id),
      memo: `Payout reversed on ticket ${p.ticket_id}`, refTicket: p.ticket_id,
      lines: payoutLines(p.store_id, name, p.amount, mode, bank).map((l) => ({ ...l, debit: l.credit, credit: l.debit })),
    });
  }

  const lots = await q<{ id: number; store_id: number; day: string; number: string }>(
    `select l.id, l.store_id, coalesce(l.dispatch_date, (l.created_at at time zone 'Asia/Kolkata')::date)::text as day, l.number
       from lots l
      where l.status in ('dispatched','settled') and l.store_id is not null
        and not exists (select 1 from journals j where j.source = 'dispatch' and j.source_id = l.id::text)`,
  );
  for (const lot of lots) {
    const parts = await q<{ stage: "melted" | "unmelted"; cost: number }>(
      `select case when t.estimate_at is null then 'unmelted' else 'melted' end as stage, sum(lt.payout)::float8 as cost
         from lot_tickets lt join tickets t on t.id = lt.ticket_id
        where lt.lot_id = $1 group by 1`,
      [lot.id],
    );
    if (parts.length === 0 || parts.every((p) => !(p.cost > 0))) continue;
    const name = await storeName(q, lot.store_id);
    await postJournal(q, {
      storeId: lot.store_id, date: lot.day, source: "dispatch", sourceId: String(lot.id),
      memo: `Dispatched ${lot.number}`, refLot: lot.id, lines: dispatchLines(lot.store_id, name, parts),
    });
  }

  const invoices = await q<{ id: number; store_id: number; taxable: number; gst: number; lot_id: number; day: string; number: string }>(
    `select i.id, i.store_id, i.taxable::float8 as taxable, (i.cgst + i.sgst + i.igst)::float8 as gst, i.lot_id,
            to_char(i.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day, i.number
       from invoices i
      where i.type = 'bullion_sale' and i.status = 'issued' and i.store_id is not null and i.lot_id is not null
        and not exists (select 1 from journals j where j.source = 'sale' and j.source_id = i.id::text)`,
  );
  for (const inv of invoices) {
    const [cost] = await q<{ cost: number }>("select coalesce(sum(payout),0)::float8 as cost from lot_tickets where lot_id = $1", [inv.lot_id]);
    const name = await storeName(q, inv.store_id);
    await postJournal(q, {
      storeId: inv.store_id, date: inv.day, source: "sale", sourceId: String(inv.id),
      memo: `Invoice ${inv.number}`, refLot: inv.lot_id,
      lines: saleLines(inv.store_id, name, num(inv.taxable), num(inv.gst), num(cost?.cost)),
    });
  }

  const settlements = await q<{
    id: number; lot_id: number; store_id: number; day: string; received: number; tds: number; tcs: number; taxable: number; gst: number; charges: number; number: string;
  }>(
    `select s.id, s.lot_id, l.store_id, coalesce(s.received_on, (s.created_at at time zone 'Asia/Kolkata')::date)::text as day,
            s.received::float8 as received, s.tds::float8 as tds, s.tcs::float8 as tcs, s.taxable::float8 as taxable, s.gst::float8 as gst,
            coalesce(s.charges, 0)::float8 as charges, l.number
       from settlements s join lots l on l.id = s.lot_id
      where l.store_id is not null
        and not exists (select 1 from journals j where j.source = 'settlement' and j.source_id = s.id::text)`,
  );
  for (const s of settlements) {
    const name = await storeName(q, s.store_id);
    const lines = [
      ...(num(s.charges) > 0 ? refiningLines(s.store_id, name, num(s.charges)) : []),
      ...receiptLines(s.store_id, name, bank, num(s.received), num(s.tds), num(s.tcs)),
    ];
    const [sale] = await q("select 1 from journals where source = 'sale' and ref_lot = $1", [s.lot_id]);
    if (!sale && num(s.taxable) > 0) {
      const [cost] = await q<{ cost: number }>("select coalesce(sum(payout),0)::float8 as cost from lot_tickets where lot_id = $1", [s.lot_id]);
      lines.unshift(...saleLines(s.store_id, name, num(s.taxable), num(s.gst), num(cost?.cost)));
    }
    if (entryProblem(lines)) continue;
    await postJournal(q, {
      storeId: s.store_id, date: s.day, source: "settlement", sourceId: String(s.id),
      memo: `Settlement of ${s.number}`, refLot: s.lot_id, lines,
    });
  }

  const settledLots = await q<{
    id: number; store_id: number; day: string; sale: number; gst: number; charges: number; number: string;
  }>(
    `select l.id, l.store_id, l.payment_date::text as day, l.sale_value::float8 as sale, coalesce(l.gst_amount,0)::float8 as gst,
            (coalesce(l.charges,0) + coalesce(l.other_costs,0))::float8 as charges, l.number
       from lots l
      where l.status = 'settled' and l.payment_date is not null and l.sale_value > 0 and l.store_id is not null
        and not exists (select 1 from settlements s where s.lot_id = l.id)
        and not exists (select 1 from journals j where j.source = 'lot-settle' and j.source_id = l.id::text)`,
  );
  for (const lot of settledLots) {
    const name = await storeName(q, lot.store_id);
    const [cost] = await q<{ cost: number }>("select coalesce(sum(payout),0)::float8 as cost from lot_tickets where lot_id = $1", [lot.id]);
    const [sale] = await q("select 1 from journals where source = 'sale' and ref_lot = $1", [lot.id]);
    const received = Math.max(0, num(lot.sale) + num(lot.gst) - num(lot.charges));
    const lines = [
      ...(sale ? [] : saleLines(lot.store_id, name, num(lot.sale), num(lot.gst), num(cost?.cost), 0)),
      ...(num(lot.charges) > 0 ? refiningLines(lot.store_id, name, num(lot.charges)) : []),
      ...receiptLines(lot.store_id, name, bank, received),
    ];
    if (entryProblem(lines)) continue;
    await postJournal(q, {
      storeId: lot.store_id, date: lot.day, source: "lot-settle", sourceId: String(lot.id),
      memo: `Settlement of ${lot.number}`, refLot: lot.id, lines,
    });
  }

  const expenses = await q<{ id: number; store_id: number; category: string; amount: number; mode: "cash" | "bank"; day: string }>(
    `select id, store_id, category, amount::float8 as amount, mode, spent_on::text as day from expenses
      where voided_at is null and not exists (select 1 from journals j where j.source = 'expense' and j.source_id = id::text)`,
  );
  for (const e of expenses) {
    const name = await storeName(q, e.store_id);
    await postJournal(q, {
      storeId: e.store_id, date: e.day, source: "expense", sourceId: String(e.id),
      memo: e.category, lines: expenseLines(e.store_id, name, "expense:" + e.category.toLowerCase().replace(/[^a-z0-9]+/g, "_"), num(e.amount), e.mode, bank),
    });
  }
  const voided = await q<{ id: number; store_id: number; category: string; amount: number; mode: "cash" | "bank"; day: string }>(
    `select id, store_id, category, amount::float8 as amount, mode, coalesce(voided_at::date, spent_on)::text as day from expenses
      where voided_at is not null
        and exists (select 1 from journals j where j.source = 'expense' and j.source_id = id::text)
        and not exists (select 1 from journals j where j.source = 'expense-void' and j.source_id = id::text)`,
  );
  for (const e of voided) {
    const name = await storeName(q, e.store_id);
    await postJournal(q, {
      storeId: e.store_id, date: e.day, source: "expense-void", sourceId: String(e.id),
      memo: `Void expense: ${e.category}`,
      lines: expenseLines(e.store_id, name, "expense:" + e.category.toLowerCase().replace(/[^a-z0-9]+/g, "_"), num(e.amount), e.mode, bank)
        .map((l) => ({ ...l, debit: l.credit, credit: l.debit })),
    });
  }
}

/** Aligns the cash account to the counted float when the day opens. */
export async function postDayOpen(q: Query, storeId: number, dayId: number, date: string, opening: number, book: number) {
  const diff = opening - book;
  if (Math.abs(diff) < 0.5) return;
  const name = await storeName(q, storeId);
  const lines = diff > 0 ? capitalFloatLines(storeId, name, diff) : cashVarianceLines(storeId, name, diff);
  await postJournal(q, {
    storeId, date, source: "day-open", sourceId: String(dayId),
    memo: diff > 0 ? "Cash counted above the book, posted to capital" : "Cash counted short at opening",
    lines,
  });
}

export async function postDayClose(q: Query, storeId: number, dayId: number, date: string, variance: number) {
  if (variance === 0) return;
  const name = await storeName(q, storeId);
  await postJournal(q, {
    storeId, date, source: "day-close", sourceId: String(dayId),
    memo: variance > 0 ? "Cash over at day close" : "Cash short at day close",
    lines: cashVarianceLines(storeId, name, variance),
  });
}
