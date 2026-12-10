import "server-only";
import bcrypt from "bcryptjs";
import type { Query } from "./db";

/**
 * TEST data only. Runs when SEED_DEMO=1 and only into the store coded TEST.
 * It never updates Gurugram or any store that is not marked as a test.
 */
export async function seedDemo(q: Query) {
  const [exists] = await q("select 1 from stores where code = 'TEST'");
  if (exists) return;
  const [store] = await q<{ id: number }>(
    `insert into stores (code, name, legal_name, address, city, state_code, pincode, phone, voucher_prefix, is_test)
     values ('TEST', 'TEST — Demo Store', 'TEST ONLY — not a real shop', '1 Test Lane', 'Gurugram', '06', '122001', '9999999999', 'PV', true)
     returning id`,
  );
  const hash = await bcrypt.hash("test-only-not-real", 8);
  await q(
    `insert into users (email, name, role, password_hash, store_id, duty, phone)
     values ('test.runner@example.invalid', 'TEST Runner', 'field', $1, $2, 'runner', '9999999996')
     on conflict (email) do nothing`,
    [hash, store.id],
  );
  await q(
    `insert into partners (kind, name, address, phone, email, terms, preferred, active)
     values ('refiner', 'TEST Refiner', 'TEST industrial area', '9999999998', 'test-refiner@example.invalid', 'TEST DATA — not a real refiner', false, true)`,
  );
  await q(
    `insert into leads (store_id, name, phone, channel, source, status, notes, marketing_consent, pincode, area)
     values ($1, 'TEST Enquiry', '9999999997', 'web', 'TEST', 'new', 'TEST DATA — not a real customer', false, '122001', 'TEST')`,
    [store.id],
  );
  const [owner] = await q<{ id: number }>("select id from users where role = 'owner' order by id limit 1");
  if (owner) {
    await q(
      `insert into expenses (store_id, category, amount, mode, spent_on, note, created_by)
       values ($1, 'other', 1, 'cash', (now() at time zone 'Asia/Kolkata')::date, 'TEST DATA — demo expense of Rs 1', $2)`,
      [store.id, owner.id],
    );
  }
  const { syncBooks } = await import("./postings");
  await syncBooks(q);
}
