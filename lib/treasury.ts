import "server-only";
import { query, type Query } from "./db";
import { cashBalance, postJournal } from "./postings";
import { cashDispatchLines, cashReceiptLines, goldDispatchLines, goldReceiptLines, topupLines } from "./ledger";
import { todayIST } from "./rules";
import { floatState } from "./treasury-rules";

const fy = () => todayIST().slice(2, 4) + "-" + String(Number(todayIST().slice(2, 4)) + 1).padStart(2, "0");

async function nextNumber(q: Query, table: "cash_topups" | "inter_transfers" | "hub_lots" | "transit_manifests", prefix: string): Promise<string> {
  const [{ n }] = await q<{ n: number }>(`select count(*)::int + 1 as n from ${table}`);
  return `${prefix}/${fy()}/${String(n).padStart(4, "0")}`;
}

export async function storeCashState(storeId: number) {
  const cash = await cashBalance(query, storeId);
  const [store] = await query<{ cash_min: number; cash_max: number; name: string }>(
    "select cash_min, cash_max, name from stores where id = $1", [storeId],
  );
  return { cash, min: store?.cash_min ?? 0, max: store?.cash_max ?? 0, name: store?.name ?? "", state: floatState(cash, store?.cash_min ?? 0, store?.cash_max ?? 0) };
}

export async function postTopupDisbursement(q: Query, topupId: number, storeId: number, amount: number, userId: number) {
  const [store] = await q<{ name: string }>("select name from stores where id = $1", [storeId]);
  await postJournal(q, {
    storeId, date: todayIST(), source: "topup", sourceId: String(topupId),
    memo: `HQ cash top-up to ${store?.name ?? storeId}`, userId,
    lines: topupLines(storeId, store?.name ?? "", amount),
  });
}

export async function postTransferDispatch(q: Query, t: { id: number; kind: "cash" | "gold"; from_store: number; amount: number; fine_g: number }, userId: number) {
  const [from] = await q<{ name: string }>("select name from stores where id = $1", [t.from_store]);
  if (t.kind === "cash") {
    await postJournal(q, {
      storeId: t.from_store, date: todayIST(), source: "xfer-dispatch", sourceId: String(t.id),
      memo: `Cash dispatched from ${from?.name}`, userId,
      lines: cashDispatchLines(t.from_store, from?.name ?? "", t.amount),
    });
  } else {
    const cost = Math.round(Number(t.fine_g) * 1); // cost is stored as insured_value on the voucher; gold books move at cost below
    const [lot] = await q<{ cost: number }>(
      `select coalesce(sum(lt.payout),0)::float8 as cost from lot_tickets lt join lots l on l.id = lt.lot_id where l.store_id = $1 and l.status = 'open'`,
      [t.from_store],
    );
    const move = Math.max(1, Math.round(Number(lot?.cost) || cost || t.amount || 1));
    await postJournal(q, {
      storeId: t.from_store, date: todayIST(), source: "xfer-dispatch", sourceId: String(t.id),
      memo: `Gold dispatched from ${from?.name}`, userId,
      lines: goldDispatchLines(t.from_store, from?.name ?? "", move, "melted"),
    });
  }
}

export async function postTransferReceipt(q: Query, t: { id: number; kind: "cash" | "gold"; from_store: number; to_store: number; amount: number; verified_amount: number | null; fine_g: number }, userId: number) {
  const [from] = await q<{ name: string }>("select name from stores where id = $1", [t.from_store]);
  const [to] = await q<{ name: string }>("select name from stores where id = $1", [t.to_store]);
  if (t.kind === "cash") {
    const amount = t.verified_amount ?? t.amount;
    await postJournal(q, {
      storeId: t.to_store, date: todayIST(), source: "xfer-receipt", sourceId: String(t.id),
      memo: `Cash received at ${to?.name}`, userId,
      lines: cashReceiptLines(t.from_store, from?.name ?? "", t.to_store, to?.name ?? "", amount),
    });
  } else {
    const [j] = await q<{ debit: number }>(
      `select l.debit::float8 as debit from journal_lines l join journals jn on jn.id = l.journal_id
        join accounts a on a.id = l.account_id
       where jn.source = 'xfer-dispatch' and jn.source_id = $1 and a.system_key like 'gold_ib_transit:%'`,
      [String(t.id)],
    );
    const move = Math.max(1, Math.round(Number(j?.debit) || 1));
    await postJournal(q, {
      storeId: t.to_store, date: todayIST(), source: "xfer-receipt", sourceId: String(t.id),
      memo: `Gold received at ${to?.name}`, userId,
      lines: goldReceiptLines(t.from_store, from?.name ?? "", t.to_store, to?.name ?? "", move, "melted"),
    });
  }
}

export { nextNumber };
