import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { accountSpec, seizureLines, seizureReturnLines, trialBalance } from "./ledger.ts";
import { OS_SCHEMA } from "./os-schema.ts";
import { SCHEMA } from "./schema.ts";

test("a police enquiry, a seizure and a return stay in balance", async () => {
  const db = new PGlite();
  await db.exec(SCHEMA + OS_SCHEMA);
  const user = await db.query<{ id: number }>(
    "insert into users (email, name, role, password_hash) values ('owner@example.test','Owner','owner','x') returning id",
  );
  const store = await db.query<{ id: number }>("select id from stores where code = 'GGN'");
  const uid = user.rows[0].id;
  const sid = store.rows[0].id;
  const ticket = await db.query<{ id: number }>(
    `insert into tickets (number, status, customer_name, phone, source, visit_type, total, created_by, store_id)
     values ('GD-TEST-9001','draft','Sample Seller','9000000001','walk-in','shop',9500,$1,$2) returning id`,
    [uid, sid],
  );
  const tid = ticket.rows[0].id;
  await db.query(
    `insert into ticket_items (ticket_id, description, gross_weight, purity, purity_source)
     values ($1,'Sample chain',10,91.6,'xrf')`,
    [tid],
  );
  await db.query("update tickets set status = 'signed', signed_at = now() where id = $1", [tid]);
  const lot = await db.query<{ id: number }>(
    "insert into lots (number, status, created_by, store_id) values ('LOT-TEST-1','open',$1,$2) returning id",
    [uid, sid],
  );
  await db.query("insert into lot_tickets (lot_id, ticket_id, fine, payout, added_by) values ($1,$2,9.16,9500,$3)", [lot.rows[0].id, tid, uid]);
  const enquiry = await db.query<{ id: number }>(
    `insert into police_enquiries (asked_on, station, officer_name, officer_rank, fir_number, notice_type, items_asked, opened_by)
     values ('2026-12-17','Sample station','Officer Sample','SI','FIR-TEST-1','s106','One chain',$1) returning id`,
    [uid],
  );
  await db.query("insert into police_enquiry_tickets (enquiry_id, ticket_id) values ($1,$2)", [enquiry.rows[0].id, tid]);
  await db.query("update tickets set legal_hold = true where id = $1", [tid]);
  const seizure = await db.query<{ id: number }>(
    `insert into seizures (enquiry_id, ticket_id, memo_number, weight, cost, stage, treatment, created_by)
     values ($1,$2,'MEMO-TEST-1',10,9500,'unmelted','loss',$3) returning id`,
    [enquiry.rows[0].id, tid, uid],
  );
  await db.query("update tickets set seized_at = now() where id = $1", [tid]);
  await db.query("delete from lot_tickets where ticket_id = $1", [tid]);
  await db.query("update police_enquiries set status = 'seized' where id = $1", [enquiry.rows[0].id]);

  const lines = seizureLines(sid, "Gurugram", 9500, "unmelted", "loss");
  assert.equal(lines.reduce((s, l) => s + l.debit, 0), lines.reduce((s, l) => s + l.credit, 0));
  await post(db, sid, uid, tid, "seizure", String(seizure.rows[0].id), lines);

  const back = seizureReturnLines(sid, "Gurugram", 9500, "unmelted", "loss");
  await post(db, sid, uid, tid, "seizure-return", String(seizure.rows[0].id), back);
  await db.query("update tickets set seized_at = null where id = $1", [tid]);

  const sums = await db.query<{ d: string; c: string }>("select coalesce(sum(debit),0)::text as d, coalesce(sum(credit),0)::text as c from journal_lines");
  assert.equal(sums.rows[0].d, sums.rows[0].c);
  const tb = trialBalance(lines.concat(back).map((l) => ({ ...accountSpec(l.key, "Gurugram"), debit: l.debit, credit: l.credit })));
  assert.equal(tb.debit, tb.credit);
  assert.equal(tb.balanced, true);
  const still = await db.query<{ n: string }>("select count(*)::text as n from lot_tickets where ticket_id = $1", [tid]);
  assert.equal(still.rows[0].n, "0");
  const held = await db.query<{ seized_at: Date | null }>("select seized_at from tickets where number = 'GD-TEST-9001'");
  assert.equal(held.rows[0].seized_at, null);
  await db.close();
});

async function post(
  db: PGlite,
  storeId: number,
  userId: number,
  ticketId: number,
  source: string,
  sourceId: string,
  lines: ReturnType<typeof seizureLines>,
) {
  const journal = await db.query<{ id: number }>(
    `insert into journals (store_id, entry_date, source, source_id, memo, ref_ticket, created_by)
     values ($1,'2026-12-17',$2,$3,$4,$5,$6) returning id`,
    [storeId, source, sourceId, source, ticketId, userId],
  );
  for (const l of lines) {
    const spec = accountSpec(l.key, "Gurugram");
    const acc = await db.query<{ id: number }>(
      `insert into accounts (code, name, type, store_id, system_key) values ($1,$2,$3,$4,$5)
       on conflict (system_key) do update set name = excluded.name returning id`,
      [spec.code, spec.name, spec.type, spec.key.includes(":") ? storeId : null, spec.key],
    );
    await db.query(
      "insert into journal_lines (journal_id, account_id, debit, credit) values ($1,$2,$3,$4)",
      [journal.rows[0].id, acc.rows[0].id, l.debit, l.credit],
    );
  }
}
