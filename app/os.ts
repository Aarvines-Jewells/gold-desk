"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SENIOR, requireUser, type User } from "@/lib/auth";
import { isGstin } from "@/lib/books";
import { query, tx } from "@/lib/db";
import { pushLead } from "@/lib/notify";
import { parseBankCsv } from "@/lib/bankcsv";
import { cashBalance, postDayClose, postDayOpen, postJournal, syncBooks } from "@/lib/postings";
import { capitalFloatLines } from "@/lib/ledger";
import { channelFromVisit, mapChannel, readClickIds } from "@/lib/channels";
import { mobile, todayIST } from "@/lib/rules";
import { getStore, listStores, viewStoreId, writeStoreId, defaultStoreId, type StoreRow } from "@/lib/scope";
import { audit, fail } from "@/lib/server";

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

async function oneStore(path: string): Promise<{ user: User; store: StoreRow }> {
  const user = await requireUser();
  const id = await viewStoreId(user);
  const store = id ? await getStore(id) : null;
  if (!store) {
    fail(path, id ? "That store was not found." : "Choose one store at the top of the page first.");
    throw new Error("unreachable");
  }
  return { user, store };
}

export async function setStore(form: FormData) {
  const user = await requireUser();
  const back = String(form.get("back") ?? "/app");
  const path = back.startsWith("/app") ? back.split("?")[0] : "/app";
  const raw = String(form.get("store") ?? "all");
  const jar = await cookies();
  const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 3600 * 24 * 400 };
  const { MULTI_STORE } = await import("@/lib/rbac");
  if (user.role !== "owner" && !MULTI_STORE.includes(user.role)) jar.set("gd_store", String(await writeStoreId(user)), opts);
  else if (raw === "all") jar.set("gd_store", "all", opts);
  else {
    const store = await getStore(Number(raw));
    if (!store) fail(path, "That store was not found.");
    jar.set("gd_store", String(store!.id), opts);
  }
  revalidatePath("/app", "layout");
  redirect(path);
}

const TASKS = [
  "Opening cash counted",
  "Today's rates published",
  "Scale checked",
  "Gold in the safe counted",
  "Follow up leads that are due",
];

export async function openDay(form: FormData) {
  const { user, store } = await oneStore("/app/day");
  if (!SENIOR.includes(user.role) && user.role !== "accountant") fail("/app/day", "A manager opens the day.");
  const opening = Number(text(form, "opening_cash", 12));
  const note = text(form, "opening_note", 300);
  const scaleOk = form.get("scale_ok") === "on";
  const scaleNote = text(form, "scale_note", 200);
  const day = todayIST();
  if (!Number.isInteger(opening) || opening < 0) fail("/app/day", "Enter the counted cash in whole rupees.");
  const [snap] = await query<{ id: number }>("select id from rate_snapshots where store_id = $1 order by id desc limit 1", [store.id]);
  if (!snap) fail("/app/day", "Publish this store's rates before opening the day.");
  if (!scaleOk && scaleNote.length < 3) fail("/app/day", "If the scale check did not pass, write what is wrong.");
  await syncBooks();
  const book = await cashBalance(query, store.id);
  if (Math.abs(opening - book) >= 1 && note.length < 5) fail("/app/day", "The count does not match the cash book. Write where the difference comes from.");
  const [exists] = await query("select 1 from business_days where store_id = $1 and day = $2::date", [store.id, day]);
  if (exists) fail("/app/day", "This store is already open today.");
  await tx(async (q) => {
    const [{ id }] = await q<{ id: number }>(
      `insert into business_days (store_id, day, opening_cash, opening_note, snapshot_id, scale_ok, scale_note, opened_by)
       values ($1,$2::date,$3,$4,$5,$6,$7,$8) returning id`,
      [store.id, day, opening, note, snap.id, scaleOk, scaleNote, user.id],
    );
    for (const title of TASKS) {
      await q("insert into day_tasks (store_id, day, title, done_at, done_by) values ($1,$2::date,$3, case when $4 then now() else null end, case when $4 then $5 else null end)", [
        store.id, day, title, ["Opening cash counted", "Today's rates published", "Scale checked"].includes(title) && (title !== "Scale checked" || scaleOk), user.id,
      ]);
    }
    await postDayOpen(q, store.id, id, day, opening, book);
    await audit(user.id, "Day opened", `${store.name} ${day}: counted Rs ${opening}, book was Rs ${Math.round(book)}`, q);
  });
  revalidatePath("/app/day");
  redirect("/app/day?saved=1");
}

export async function closeDay(form: FormData) {
  const user = await requireUser(["owner"]);
  const { store } = await oneStore("/app/day");
  const day = todayIST();
  const counted = Number(text(form, "closing_cash", 12));
  const reason = text(form, "variance_reason", 300);
  if (!Number.isInteger(counted) || counted < 0) fail("/app/day", "Enter the closing cash count in whole rupees.");
  const [open] = await query<{ id: number; opening_cash: number }>(
    "select id, opening_cash from business_days where store_id = $1 and day = $2::date and status = 'open'",
    [store.id, day],
  );
  if (!open) fail("/app/day", "Open the day before closing it.");
  const [moved] = await query<{ out: number; exp: number; inn: number }>(
    `select
       (select coalesce(sum(amount),0)::int from payments p join tickets t on t.id = p.ticket_id
         where p.mode = 'cash' and p.reversed_at is null and t.store_id = $1 and (p.paid_at at time zone 'Asia/Kolkata')::date = $2::date) as out,
       (select coalesce(sum(amount),0)::float8 from expenses e
         where e.store_id = $1 and e.mode = 'cash' and e.voided_at is null and e.spent_on = $2::date) as exp,
       (select coalesce(sum(d.fee_charged),0)::int from disputes d join tickets t on t.id = d.ticket_id
         where d.fee_mode = 'cash' and t.store_id = $1 and (d.resolved_at at time zone 'Asia/Kolkata')::date = $2::date) as inn`,
    [store.id, day],
  );
  const expected = open.opening_cash - Number(moved?.out ?? 0) - Math.round(Number(moved?.exp ?? 0)) + Number(moved?.inn ?? 0);
  const variance = counted - expected;
  if (variance !== 0 && reason.length < 5) fail("/app/day", "The count does not match. Write the reason before the owner signs off.");
  const [vault] = await query<{ n: number }>(
    `select count(*)::int as n from shift_handovers
      where store_id = $1 and day = $2::date and kind = 'eod_vault' and to_user is not null`,
    [store.id, day],
  );
  if (!vault?.n) fail("/app/day", "Two people must sign the vault packet count on Shift handover before the day is closed.");
  const purity = await query<{ band: string; grams: number }>(
    `select round(it.purity)::int::text as band, sum(it.gross_weight - it.deduct_weight)::float8 as grams
       from ticket_items it join tickets t on t.id = it.ticket_id
      where t.store_id = $1 and t.status = 'signed'
        and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
        and (select coalesce(sum(amount),0) from payments p where p.ticket_id = t.id and p.reversed_at is null) >= t.total
        and not exists (
          select 1 from lot_tickets lt join lots l on l.id = lt.lot_id
           where lt.ticket_id = t.id and l.status <> 'open')
      group by 1 order by 1`,
    [store.id],
  );
  await tx(async (q) => {
    await q(
      `update business_days set status = 'closed', closing_cash = $1, expected_cash = $2, variance = $3, variance_reason = $4,
              summary = $5::text::jsonb, closed_by = $6, owner_signed_by = $6, closed_at = now()
        where id = $7`,
      [counted, expected, variance, reason, JSON.stringify({ purity, purchasesCashOut: moved?.out ?? 0 }), user.id, open.id],
    );
    await postDayClose(q, store.id, open.id, day, variance);
    await audit(user.id, "Day closed", `${store.name} ${day}: counted Rs ${counted}, expected Rs ${expected}, variance Rs ${variance}. ${reason}`, q);
  });
  revalidatePath("/app/day");
  redirect("/app/day?saved=1");
}

export async function toggleTask(form: FormData) {
  const { user, store } = await oneStore("/app/day");
  const id = Number(form.get("task_id"));
  await query(
    `update day_tasks set done_at = case when done_at is null then now() else null end,
            done_by = case when done_at is null then $1 else null end
      where id = $2 and store_id = $3`,
    [user.id, id, store.id],
  );
  revalidatePath("/app/day");
  redirect("/app/day");
}

export async function checkIn(form: FormData) {
  const user = await requireUser();
  const storeId = await viewStoreId(user) ?? await writeStoreId(user);
  const day = todayIST();
  await query(
    `insert into attendance (user_id, store_id, day) values ($1,$2,$3::date)
     on conflict (user_id, day) do nothing`,
    [user.id, storeId, day],
  );
  await audit(user.id, "Checked in", `${day} at store ${storeId}`);
  revalidatePath("/app/staff");
  redirect(String(form.get("back") ?? "/app/staff"));
}

export async function checkOut() {
  const user = await requireUser();
  await query("update attendance set check_out = now() where user_id = $1 and day = $2::date and check_out is null", [user.id, todayIST()]);
  revalidatePath("/app/staff");
  redirect("/app/staff");
}

export async function launchStore(form: FormData) {
  const owner = await requireUser(["owner"]);
  const code = text(form, "code", 6).toUpperCase();
  const name = text(form, "name", 80);
  const legal = text(form, "legal_name", 120);
  const gstin = text(form, "gstin", 15).toUpperCase();
  const address = text(form, "address", 200);
  const city = text(form, "city", 60);
  const state = text(form, "state_code", 2);
  const pin = text(form, "pincode", 6);
  const phone = text(form, "phone", 20);
  const prefix = text(form, "voucher_prefix", 6).toUpperCase() || "PV";
  const opening = Number(text(form, "opening_cash", 12) || "0");
  const staffName = text(form, "staff_name", 80);
  const staffEmail = text(form, "staff_email", 120).toLowerCase();
  const staffPassword = String(form.get("staff_password") ?? "");
  const scaleLabel = text(form, "scale_label", 60);
  const scaleClass = text(form, "scale_class", 2);
  const cert = text(form, "certificate_no", 40);
  const verified = text(form, "verified_on", 10);
  const valid = text(form, "valid_until", 10);
  const xrf = text(form, "xrf_label", 60);
  if (!/^[A-Z]{2,6}$/.test(code) || code === "GGN" || code === "TEST") fail("/app/stores/new", "The store code is 2 to 6 letters, and cannot be GGN or TEST.");
  if (name.length < 3 || address.length < 10 || !/^[0-9]{2}$/.test(state)) fail("/app/stores/new", "Enter the store name, a full address and the 2-digit GST state code.");
  if (gstin && !isGstin(gstin)) fail("/app/stores/new", "That GSTIN is not in the right format.");
  if (pin && !/^[1-9][0-9]{5}$/.test(pin)) fail("/app/stores/new", "The PIN code is 6 digits.");
  if (!Number.isInteger(opening) || opening < 0) fail("/app/stores/new", "Opening cash is a whole number of rupees, or 0.");
  if (staffName.length < 2 || !staffEmail.includes("@") || staffPassword.length < 8) fail("/app/stores/new", "The first manager needs a name, an email and a password of at least 8 characters.");
  if (scaleLabel.length < 2 || (scaleClass !== "I" && scaleClass !== "II") || cert.length < 2 || !isDate(verified) || !isDate(valid))
    fail("/app/stores/new", "Enter the scale, its class (I or II), the certificate number and the dates.");
  if (xrf.length < 2) fail("/app/stores/new", "Enter the XRF machine's name.");
  const [taken] = await query("select 1 from stores where code = $1", [code]);
  if (taken) fail("/app/stores/new", "That store code is already used.");
  const [emailTaken] = await query("select 1 from users where email = $1", [staffEmail]);
  if (emailTaken) fail("/app/stores/new", "That email already has an account.");
  const ggn = (await listStores(true)).find((s) => s.code === "GGN");
  const id = await tx(async (q) => {
    const [{ id }] = await q<{ id: number }>(
      `insert into stores (code, name, legal_name, gstin, address, city, state_code, pincode, phone, opening_cash, voucher_prefix, launched_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
      [code, name, legal || name, gstin || null, address, city, state, pin, phone, opening, prefix, owner.id],
    );
    const hash = await bcrypt.hash(staffPassword, 12);
    const [{ id: managerId }] = await q<{ id: number }>(
      "insert into users (email, name, role, password_hash, store_id) values ($1,$2,'manager',$3,$4) returning id",
      [staffEmail, staffName, hash, id],
    );
    await q("insert into user_stores (user_id, store_id) values ($1,$2) on conflict do nothing", [managerId, id]);
    await q(
      `insert into devices (kind, label, accuracy_class, certificate_no, verified_on, valid_until, location, added_by, store_id)
       values ('scale',$1,$2,$3,$4::date,$5::date,'shop',$6,$7)`,
      [scaleLabel, scaleClass, cert, verified, valid, owner.id, id],
    );
    await q("insert into devices (kind, label, added_by, store_id) values ('xrf',$1,$2,$3)", [xrf, owner.id, id]);
    if (form.get("copy_rates") === "on" && ggn) {
        await q(
          `insert into rate_snapshots (config, created_by, store_id)
           select config, $1, $2 from rate_snapshots where store_id = $3 order by id desc limit 1`,
          [owner.id, id, ggn.id],
        );
    }
    if (opening > 0) {
      await postJournal(q, {
        storeId: id, date: todayIST(), source: "store-capital", sourceId: String(id),
        memo: `Opening cash at ${name}`, userId: owner.id, lines: capitalFloatLines(id, name, opening),
      });
    }
    await audit(owner.id, "Store launched", `${code} ${name}. Manager ${staffEmail}. Opening cash Rs ${opening}.`, q);
    return id;
  });
  (await cookies()).set("gd_store", String(id), { httpOnly: true, sameSite: "lax", path: "/", maxAge: 3600 * 24 * 400 });
  revalidatePath("/app", "layout");
  redirect("/app/stores?saved=1");
}

export async function savePartner(form: FormData) {
  const user = await requireUser(SENIOR);
  const name = text(form, "name", 80);
  const kind = form.get("kind") === "dealer" ? "dealer" : "refiner";
  const gstin = text(form, "gstin", 15).toUpperCase();
  if (name.length < 3) fail("/app/dispatch", "Enter the refiner or dealer's name.");
  if (gstin && !isGstin(gstin)) fail("/app/dispatch", "That GSTIN is not in the right format.");
  await query(
    `insert into partners (kind, name, gstin, address, state_code, phone, email, bank_name, account_no, ifsc, terms, preferred, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [kind, name, gstin || null, text(form, "address", 200), text(form, "state_code", 2) || "06", text(form, "phone", 20),
     text(form, "email", 120), text(form, "bank_name", 60), text(form, "account_no", 20), text(form, "ifsc", 11).toUpperCase(),
     text(form, "terms", 300), form.get("preferred") === "on", user.id],
  );
  await audit(user.id, "Partner saved", `${kind}: ${name}`);
  revalidatePath("/app/dispatch");
  redirect("/app/dispatch?saved=1");
}

export async function recordHandover(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("dispatch_id"));
  const path = `/app/dispatch/${id}`;
  const step = form.get("step") === "runner_to_partner" ? "runner_to_partner" : "store_to_runner";
  const signature = String(form.get("signature") ?? "");
  if (!signature.startsWith("data:image/png;base64,") || signature.length < 1500) fail(path, "Sign the hand-over on the screen.");
  const fromName = text(form, "from_name", 80);
  const toName = text(form, "to_name", 80);
  if (fromName.length < 2 || toName.length < 2) fail(path, "Enter who handed the gold over and who received it.");
  const [d] = await query<{ id: number; status: string; store_id: number; number: string; partner: string | null; gstin: string | null; partner_id: number | null }>(
    `select d.id, d.status, d.store_id, d.number, p.name as partner, p.gstin, d.partner_id
       from dispatches d left join partners p on p.id = d.partner_id where d.id = $1`,
    [id],
  );
  if (!d || d.status === "cancelled") fail("/app/dispatch", "That pickup was not found.");
  await tx(async (q) => {
    await q(
      "insert into handovers (dispatch_id, step, from_name, to_name, signature, note, user_id) values ($1,$2,$3,$4,$5,$6,$7)",
      [id, step, fromName, toName, signature, text(form, "note", 200), user.id],
    );
    if (step === "store_to_runner") await q("update dispatches set status = 'collected' where id = $1 and status = 'planned'", [id]);
    if (step === "runner_to_partner") {
      await q("update dispatches set status = 'delivered' where id = $1", [id]);
      await q(
        `update lots set status = 'dispatched', dispatch_to = $2, refiner_gstin = $3, dispatch_date = $4::date, partner_id = $5
          where id in (select lot_id from dispatch_lots where dispatch_id = $1) and status = 'open'`,
        [id, d.partner ?? toName, d.gstin, todayIST(), d.partner_id],
      );
    }
    await audit(user.id, "Gold handed over", `${d.number}: ${step} from ${fromName} to ${toName}`, q);
  });
  await syncBooks();
  revalidatePath("/app/dispatch");
  redirect(path);
}

export async function recordSettlement(form: FormData) {
  const user = await requireUser(["owner", "accountant", "manager"]);
  const lotId = Number(form.get("lot_id"));
  const path = "/app/dispatch";
  const fine = Number(text(form, "fine_gold", 12));
  const rate = Number(text(form, "rate", 12));
  const taxable = Number(text(form, "taxable", 14));
  const gst = Number(text(form, "gst", 14));
  const tds = Number(text(form, "tds", 14) || "0");
  const tcs = Number(text(form, "tcs", 14) || "0");
  const charges = Number(text(form, "charges", 14) || "0");
  const received = Number(text(form, "received", 14));
  const utr = text(form, "utr", 30).toUpperCase();
  const on = text(form, "received_on", 10);
  if (!(fine > 0) || !(taxable > 0) || !(gst >= 0) || !(received >= 0)) fail(path, "Enter the fine gold, the taxable value, GST and the amount received.");
  if (!(tds >= 0 && tcs >= 0 && charges >= 0)) fail(path, "TDS, TCS and charges cannot be negative.");
  if (!isDate(on) || on > todayIST()) fail(path, "Enter the date the money was received.");
  if (utr && !/^[A-Z0-9]{6,30}$/.test(utr)) fail(path, "The UTR is 6 to 30 letters and digits.");
  const [lot] = await query<{ id: number; status: string; number: string }>("select id, status, number from lots where id = $1", [lotId]);
  if (!lot || lot.status === "open") fail(path, "Dispatch the lot before recording what the refiner paid.");
  await tx(async (q) => {
    await q(
      `insert into settlements (lot_id, fine_gold, rate, taxable, gst, tds, tcs, charges, received, utr, received_on, note, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13)`,
      [lotId, fine.toFixed(3), Number.isFinite(rate) ? rate.toFixed(2) : null, taxable.toFixed(2), gst.toFixed(2), tds.toFixed(2), tcs.toFixed(2),
       charges.toFixed(2), received.toFixed(2), utr || null, on, text(form, "note", 200), user.id],
    );
    await q(
      `update lots set credited_fine = $1, sale_value = $2, gst_amount = $3, charges = $4, payment_date = $5::date, status = 'settled'
        where id = $6 and status = 'dispatched'`,
      [fine.toFixed(3), taxable.toFixed(2), gst.toFixed(2), charges.toFixed(2), on, lotId],
    );
    await audit(user.id, "Refiner settlement", `${lot.number}: fine ${fine} g, taxable ${taxable}, GST ${gst}, TDS ${tds}, TCS ${tcs}, received ${received}, UTR ${utr || "none"}. Confirm TDS/TCS with the CA.`, q);
  });
  await syncBooks();
  revalidatePath("/app", "layout");
  redirect("/app/dispatch?saved=1");
}

const CATEGORIES = ["rent", "salaries", "security", "transport", "melting", "marketing", "utilities", "other"];

export async function saveExpense(form: FormData) {
  const { user, store } = await oneStore("/app/expenses");
  if (!["owner", "accountant", "manager"].includes(user.role)) fail("/app/expenses", "You cannot record expenses.");
  const category = text(form, "category", 20);
  const amount = Number(text(form, "amount", 12));
  const mode = form.get("mode") === "bank" ? "bank" : "cash";
  const spent = text(form, "spent_on", 10) || todayIST();
  if (!CATEGORIES.includes(category)) fail("/app/expenses", "Choose a category.");
  if (!(amount > 0)) fail("/app/expenses", "Enter the amount.");
  if (!isDate(spent) || spent > todayIST()) fail("/app/expenses", "The date cannot be in the future.");
  await query(
    "insert into expenses (store_id, category, amount, mode, spent_on, note, created_by) values ($1,$2,$3,$4,$5::date,$6,$7)",
    [store.id, category, amount.toFixed(2), mode, spent, text(form, "note", 200), user.id],
  );
  await syncBooks();
  await audit(user.id, "Expense recorded", `${store.name}: ${category} Rs ${amount} by ${mode}`);
  revalidatePath("/app/expenses");
  redirect("/app/expenses?saved=1");
}

export async function voidExpense(form: FormData) {
  const user = await requireUser(["owner"]);
  const reason = text(form, "reason", 200);
  if (reason.length < 5) fail("/app/expenses", "Give a reason. The expense stays on record.");
  await query("update expenses set voided_at = now(), void_reason = $1, voided_by = $2 where id = $3 and voided_at is null", [
    reason, user.id, Number(form.get("id")),
  ]);
  await syncBooks();
  await audit(user.id, "Expense voided", reason);
  revalidatePath("/app/expenses");
  redirect("/app/expenses?saved=1");
}

export async function saveLead(form: FormData) {
  const { user, store } = await oneStore("/app/leads");
  const name = text(form, "name", 80);
  const phone = mobile(text(form, "phone", 20));
  const channelRaw = text(form, "channel", 20);
  if (!phone || name.length < 2) {
    fail("/app/leads", "Enter a name and a 10-digit mobile number.");
    throw new Error("unreachable");
  }
  const allowed = ["walkin", "walk_in", "call", "direct_call", "whatsapp", "doorstep", "web", "website", "gmb", "google_ads", "meta_ads", "instagram", "referral"];
  if (!allowed.includes(channelRaw)) fail("/app/leads", "Choose how the enquiry came in.");
  const channel = mapChannel(channelRaw, "walk_in");
  const consent = form.get("marketing_consent") === "on";
  await query(
    `insert into leads (store_id, name, phone, channel, source, utm_source, utm_medium, utm_campaign, area, pincode, next_follow_up, notes, marketing_consent, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::date,$12,$13,$14)`,
    [store.id, name, phone, channel, text(form, "source", 40) || channel, text(form, "utm_source", 80), text(form, "utm_medium", 80),
     text(form, "utm_campaign", 80), text(form, "area", 60), text(form, "pincode", 6), text(form, "next_follow_up", 10) || null,
     text(form, "notes", 300), consent, user.id],
  );
  if (consent) await pushLead({ name, phone, source: channel, store: store.name });
  await audit(user.id, "Lead added", `${name}, ${channel}, marketing consent ${consent ? "yes" : "no"}`);
  revalidatePath("/app/leads");
  redirect("/app/leads?saved=1");
}

export async function followUp(form: FormData) {
  const user = await requireUser();
  const note = text(form, "note", 300);
  const id = Number(form.get("lead_id"));
  if (note.length < 2) fail("/app/leads", "Write what was said.");
  const status = text(form, "status", 12);
  await tx(async (q) => {
    await q("insert into lead_followups (lead_id, note, user_id) values ($1,$2,$3)", [id, note, user.id]);
    if (["new", "contacted", "booked", "won", "lost"].includes(status)) {
      await q("update leads set status = $1, next_follow_up = $2::date where id = $3", [status, text(form, "next_follow_up", 10) || null, id]);
    }
  });
  revalidatePath("/app/leads");
  redirect("/app/leads?saved=1");
}

export async function saveSpend(form: FormData) {
  const user = await requireUser(["owner"]);
  const { store } = await oneStore("/app/marketing");
  const channel = text(form, "channel", 40);
  const month = text(form, "month", 7);
  const amount = Number(text(form, "amount", 12));
  if (channel.length < 2 || !/^\d{4}-\d{2}$/.test(month) || !(amount >= 0)) fail("/app/marketing", "Enter the channel, the month and the amount spent.");
  await query(
    "insert into marketing_spend (store_id, channel, month, amount, note, created_by) values ($1,$2,$3::date,$4,$5,$6)",
    [store.id, channel, month + "-01", amount.toFixed(2), text(form, "note", 200), user.id],
  );
  await audit(user.id, "Marketing spend recorded", `${store.name} ${channel} ${month}: Rs ${amount}`);
  revalidatePath("/app/marketing");
  redirect("/app/marketing?saved=1");
}

export async function importStatement(form: FormData) {
  const user = await requireUser(["owner", "accountant"]);
  const raw = String(form.get("csv") ?? "");
  const rows = parseBankCsv(raw);
  if (rows.length === 0) fail("/app/books", "No rows were read. The file needs a header with Date and Amount, or Debit and Credit, and a UTR column.");
  const [bank] = await query<{ id: number }>("select id from bank_accounts where active order by id limit 1");
  if (!bank) fail("/app/books", "No bank account is set up.");
  await tx(async (q) => {
    for (const r of rows) {
      await q(
        "insert into bank_lines (bank_account_id, line_date, narration, amount, utr, imported_by) values ($1,$2::date,$3,$4,$5,$6)",
        [bank.id, r.date, r.narration, r.amount.toFixed(2), r.utr, user.id],
      );
    }
    await audit(user.id, "Bank statement imported", `${rows.length} lines`, q);
  });
  revalidatePath("/app/books");
  redirect("/app/books?view=bank&saved=1");
}

export async function setDuty(form: FormData) {
  const owner = await requireUser(["owner"]);
  const duty = form.get("duty") === "runner" ? "runner" : "";
  await query("update users set duty = $1, store_id = coalesce($2, store_id) where id = $3", [
    duty, Number(form.get("store_id")) || null, Number(form.get("user_id")),
  ]);
  await audit(owner.id, "Staff duty updated", `User ${form.get("user_id")} duty ${duty || "none"}`);
  revalidatePath("/app/staff");
  redirect("/app/staff?saved=1");
}

export async function publicEnquiry(form: FormData) {
  const name = text(form, "name", 80);
  const phone = mobile(text(form, "phone", 20));
  if (!name || !phone) redirect("/?error=" + encodeURIComponent("Enter your name and a 10-digit mobile number."));
  const storeId = await defaultStoreId();
  const consent = form.get("marketing_consent") === "on";
  const click = readClickIds(form);
  const channel = channelFromVisit(click, click.utm_source);
  await query(
    `insert into leads (store_id, name, phone, channel, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
        gclid, fbclid, wbraid, gbraid, pincode, notes, marketing_consent)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [storeId, name, phone, channel, click.utm_source || "rate-board", click.utm_source, click.utm_medium,
     click.utm_campaign, click.utm_term, click.utm_content, click.gclid, click.fbclid, click.wbraid, click.gbraid,
     text(form, "pincode", 6), "Asked for a call from the rate board", consent],
  );
  if (consent) {
    const store = await getStore(storeId);
    await pushLead({ name, phone, source: "rate-board", store: store?.name ?? "" });
  }
  redirect("/?saved=1");
}

export async function saveTrackingNumber(form: FormData) {
  const user = await requireUser(["owner"]);
  const { store } = await oneStore("/app/marketing");
  const phone = text(form, "phone", 20);
  const key = phone.replace(/\D/g, "").slice(-10);
  const channel = mapChannel(text(form, "channel", 20), "direct_call");
  if (key.length < 8) fail("/app/marketing", "Enter the tracking number as dialled, with at least 8 digits.");
  await query(
    `insert into tracking_numbers (phone, phone_key, store_id, channel, campaign_label, active, created_by)
     values ($1,$2,$3,$4,$5,true,$6)
     on conflict (phone_key) do update set phone = excluded.phone, store_id = excluded.store_id,
       channel = excluded.channel, campaign_label = excluded.campaign_label, active = true`,
    [phone, key, store.id, channel, text(form, "campaign_label", 80), user.id],
  );
  await audit(user.id, "Tracking number saved", `${phone} → ${channel} ${store.name}`);
  revalidatePath("/app/marketing");
  redirect("/app/marketing?saved=1");
}

export async function setTrackingActive(form: FormData) {
  const user = await requireUser(["owner"]);
  const id = Number(form.get("id"));
  const active = form.get("active") === "1";
  await query("update tracking_numbers set active = $1 where id = $2", [active, id]);
  await audit(user.id, active ? "Tracking number switched on" : "Tracking number switched off", String(id));
  revalidatePath("/app/marketing");
  redirect("/app/marketing?saved=1");
}

export async function saveStoreHours(form: FormData) {
  const user = await requireUser(["owner"]);
  const { store } = await oneStore("/app/marketing");
  await query("update stores set hours = $1 where id = $2", [text(form, "hours", 120), store.id]);
  await audit(user.id, "Store hours saved", store.name);
  revalidatePath("/app/marketing");
  redirect("/app/marketing?saved=1");
}

export async function pushMetaConversions() {
  const user = await requireUser(["owner"]);
  const { conversionFacts } = await import("@/lib/intake");
  const { pushMetaCapi } = await import("@/lib/conversions");
  const { viewStoreId } = await import("@/lib/scope");
  const rows = await conversionFacts(query, await viewStoreId(user));
  const result = await pushMetaCapi(rows.map((r) => ({
    gclid: r.gclid, gbraid: r.gbraid, wbraid: r.wbraid, fbclid: r.fbclid, phone: r.phone,
    conversionName: "Gold sale signed", conversionTime: new Date(r.signed_at).toISOString(),
    conversionValue: Number(r.total) || 0, currency: "INR", channel: r.channel, ticketNumber: r.ticket_number,
  })));
  await audit(user.id, "Meta conversions pushed", `${result.status} ${result.sent} ${result.detail}`);
  revalidatePath("/app/marketing");
  redirect("/app/marketing?saved=1");
}
