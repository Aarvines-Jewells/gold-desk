"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CAN_WRITE_TICKETS, ROLES, SENIOR, endSession, requireUser, startSession } from "@/lib/auth";
import { query, tx, type Query } from "@/lib/db";
import { DEFAULT_BRAND, getBrand, getItems, getKyc, holdMatch, latestSnapshot, snapshotById, type Brand, type Item, type Ticket } from "@/lib/data";
import { stageTotals } from "@/lib/melt";
import { quoteItem, validateConfig, type RateConfig } from "@/lib/pricing";
import { FLAGS, fineDropPercent, mobile, signBlockers } from "@/lib/rules";
import { audit, fail, logEvent, openTicket, rupees } from "@/lib/server";

// ---------- login ----------

// Slows password guessing: 5 failures per email lock it for 15 minutes. In-memory, per server instance.
const attempts = new Map<string, { n: number; until: number }>();

export async function login(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const now = Date.now();
  const a = attempts.get(email);
  if (a && a.n >= 5 && a.until > now) fail("/login", "Too many attempts. Try again in 15 minutes.");
  const [user] = await query<{ id: number; password_hash: string }>(
    "select id, password_hash from users where email = $1 and active",
    [email],
  );
  // Always run a hash comparison so response time does not reveal whether the email exists.
  const ok = await bcrypt.compare(password, user?.password_hash ?? "$2b$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali");
  if (!user || !ok) {
    const n = a && a.until > now ? a.n + 1 : 1;
    attempts.set(email, { n, until: now + 15 * 60_000 });
    fail("/login", "Wrong email or password.");
  }
  attempts.delete(email);
  await startSession(user.id);
  redirect("/app");
}

export async function logout() {
  await endSession();
  redirect("/login");
}

// ---------- rates (owner) ----------

const bandSchema = z.object({
  karat: z.number(),
  fineness: z.number(),
  mode: z.enum(["inherit", "percent", "tunch", "fixed"]),
  value: z.number().nullable(),
  visible: z.boolean(),
});
const configSchema = z.object({
  marketRate: z.number(),
  global: z.object({ mode: z.enum(["percent", "tunch"]), value: z.number() }),
  bands: z.array(bandSchema).max(40),
});

export async function publishRates(_prev: string | null, form: FormData): Promise<string | null> {
  const user = await requireUser(["owner"]);
  let parsed;
  try {
    parsed = configSchema.safeParse(JSON.parse(String(form.get("config") ?? "")));
  } catch {
    return "Could not read the rate table.";
  }
  if (!parsed.success) return "Some values are missing or not numbers.";
  const cfg: RateConfig = {
    ...parsed.data,
    bands: [...parsed.data.bands]
      .map((b) => ({ ...b, value: b.mode === "inherit" ? null : b.value }))
      .sort((a, b) => b.fineness - a.fineness),
  };
  const err = validateConfig(cfg);
  if (err) return err;
  await query("insert into rate_snapshots (config, created_by) values ($1::text::jsonb, $2)", [JSON.stringify(cfg), user.id]);
  revalidatePath("/", "layout");
  redirect("/app/rates?saved=1");
}

// ---------- settings (owner) ----------

export async function saveBrand(form: FormData) {
  const owner = await requireUser(["owner"]);
  const s = (k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
  const n = (k: string) => Number(form.get(k));
  const gstin = s("gstin", 15).toUpperCase(), pan = s("pan", 10).toUpperCase();
  if (!s("brandName", 60)) fail("/app/settings", "Enter the trading name.");
  if (s("address", 200).length < 10 || s("phone", 20).length < 8) fail("/app/settings", "Enter the business address and phone. They are printed on every purchase voucher.");
  if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) fail("/app/settings", "That GSTIN is not in the right format. Leave it blank if you do not have it to hand.");
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) fail("/app/settings", "That business PAN is not in the right format.");
  if (!(n("cashLimit") >= 0 && n("cashLimit") <= 200000)) fail("/app/settings", "Enter a cash limit between 0 and 2,00,000.");
  if (!(n("panGate") >= 0 && n("panGate") <= 10000000)) fail("/app/settings", "Enter a valid PAN threshold.");
  if (!(n("pmlaCash") >= 0)) fail("/app/settings", "Enter a valid cash reporting threshold.");
  if (!(n("varianceLimit") >= 0 && n("varianceLimit") <= 100)) fail("/app/settings", "The melt loss limit is a percentage between 0 and 100.");
  const value: Brand = {
    brandName: s("brandName", 60),
    legalName: s("legalName", 80) || DEFAULT_BRAND.legalName,
    address: s("address", 200),
    phone: s("phone", 20),
    gstin, pan,
    cashLimit: Math.round(n("cashLimit")),
    panGate: Math.round(n("panGate")),
    pmlaCash: Math.round(n("pmlaCash")),
    varianceLimit: Math.round(n("varianceLimit") * 100) / 100,
  };
  const before = await getBrand();
  const changed = (Object.keys(value) as (keyof Brand)[])
    .filter((k) => value[k] !== before[k])
    .map((k) => `${k}: ${before[k] === "" ? "(blank)" : before[k]} -> ${value[k] === "" ? "(blank)" : value[k]}`);
  await query(
    "insert into settings (key, value) values ('brand', $1::text::jsonb) on conflict (key) do update set value = excluded.value",
    [JSON.stringify(value)],
  );
  if (changed.length > 0) await audit(owner.id, "Settings changed", changed.join("; "));
  revalidatePath("/", "layout");
  redirect("/app/settings?saved=1");
}

export async function createUser(form: FormData) {
  const owner = await requireUser(["owner"]);
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(60),
      email: z.string().trim().toLowerCase().email().max(120),
      role: z.enum(ROLES as [string, ...string[]]),
      password: z.string().min(10).max(100),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) fail("/app/settings", "Name, a valid email, a role and a password of 10+ characters are required.");
  const { name, email, role, password } = parsed.data!;
  const [exists] = await query("select 1 from users where email = $1", [email]);
  if (exists) fail("/app/settings", "That email already has an account.");
  await query("insert into users (email, name, role, password_hash) values ($1,$2,$3,$4)", [
    email, name, role, await bcrypt.hash(password, 12),
  ]);
  await audit(owner.id, "Staff member added", `${name} (${email}) as ${role}`);
  revalidatePath("/app/settings");
  redirect("/app/settings?saved=1");
}

export async function setUserActive(form: FormData) {
  const me = await requireUser(["owner"]);
  const id = Number(form.get("id"));
  const active = form.get("active") === "1";
  if (id === me.id) fail("/app/settings", "You cannot deactivate your own account.");
  const [u] = await query<{ email: string }>("update users set active = $1 where id = $2 returning email", [active, id]);
  if (u) await audit(me.id, active ? "Staff member reactivated" : "Staff member deactivated", u.email);
  revalidatePath("/app/settings");
  redirect("/app/settings");
}

// ---------- tickets ----------

const itemLine = (d: { description: string; gross_weight: number; deduct_weight: number; purity: number }) =>
  `${d.description}: ${(d.gross_weight - d.deduct_weight).toFixed(3)} g net at ${d.purity.toFixed(2)}%`;

const customerSchema = z.object({
  customer_name: z.string().trim().min(2).max(80),
  phone: z.string().trim().max(20),
  source: z.enum(["walk-in", "whatsapp", "google", "referral", "instagram", "other"]),
  visit_type: z.enum(["shop", "doorstep"]),
  address: z.string().trim().max(300).optional(),
});

function customerProblem(form: FormData) {
  const parsed = customerSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return {
      error:
        field === "customer_name" ? "Enter the customer's name (at least 2 letters)."
        : "Check the customer details.",
    };
  }
  const phone = mobile(parsed.data.phone);
  if (!phone) return { error: "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9." };
  if (parsed.data.visit_type === "doorstep" && !parsed.data.address) return { error: "A doorstep visit needs an address." };
  return { data: { ...parsed.data, phone } };
}

export type TicketFormState = { error: string; values: Record<string, string> } | null;

export async function createTicket(_prev: TicketFormState, form: FormData): Promise<TicketFormState> {
  const user = await requireUser(CAN_WRITE_TICKETS);
  const r = customerProblem(form);
  if (!r.data) {
    // Hand back what was typed, so nothing has to be entered twice.
    const values: Record<string, string> = {};
    for (const k of ["customer_name", "phone", "source", "visit_type", "address"]) values[k] = String(form.get(k) ?? "").slice(0, 300);
    return { error: r.error, values };
  }
  const d = r.data;
  const held = await holdMatch({ phone: d.phone });
  if (held) {
    await audit(user.id, "Hold list match: ticket refused", `Phone ${d.phone}, name given ${d.customer_name}. Entry: ${held.note}`);
    const values: Record<string, string> = {};
    for (const k of ["customer_name", "phone", "source", "visit_type", "address"]) values[k] = String(form.get(k) ?? "").slice(0, 300);
    return { error: "This phone number is on the hold list. Do not buy from this person. Tell the owner now.", values };
  }
  const id = await tx(async (q) => {
    const [{ id }] = await q<{ id: number }>(
      `insert into tickets (customer_name, phone, source, visit_type, address, created_by)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [d.customer_name, d.phone, d.source, d.visit_type, d.address || null, user.id],
    );
    await q("update tickets set number = $1 where id = $2", ["GD-" + String(id).padStart(5, "0"), id]);
    await logEvent(q, id, user.id, "Ticket created");
    return id;
  });
  redirect(`/app/tickets/${id}`);
}

export async function updateCustomer(form: FormData) {
  const { user, ticket, path } = await openTicket(form);
  const r = customerProblem(form);
  if (!r.data) fail(path, r.error);
  const d = r.data!;
  await tx(async (q) => {
    await q("update tickets set customer_name=$1, phone=$2, source=$3, visit_type=$4, address=$5 where id=$6", [
      d.customer_name, d.phone, d.source, d.visit_type, d.address || null, ticket.id,
    ]);
    await logEvent(q, ticket.id, user.id, "Customer details changed", `Was: ${ticket.customer_name}, ${ticket.phone}`);
  });
  revalidatePath(path);
  redirect(path);
}

export async function voidTicket(form: FormData) {
  const owner = await requireUser(["owner"]);
  const { ticket, path } = await openTicket(form);
  const reason = String(form.get("reason") ?? "").trim().slice(0, 200);
  if (reason.length < 3) fail(path, "Give a short reason for voiding this ticket.");
  if (form.get("confirm_number") !== ticket.number) fail(path, "Voiding was not confirmed, so nothing was changed.");
  await tx(async (q) => {
    await logEvent(q, ticket.id, owner.id, "Ticket voided", reason);
    await q("update tickets set status = 'void' where id = $1 and status = 'draft'", [ticket.id]);
  });
  revalidatePath("/app", "layout");
  redirect(path);
}

const MAX_WEIGHT = 5000;

export async function addItem(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const melt = ticket.status === "melting";
  const description = String(form.get("description") ?? "").trim();
  const gross = Number(form.get("gross_weight"));
  const deduct = melt ? 0 : Number(form.get("deduct_weight") || 0);
  const purity = Number(form.get("purity"));
  const source = String(form.get("purity_source") ?? "");
  if (description.length < 2 || description.length > 80) fail(path, "Describe the item in 2 to 80 characters.");
  if (!(gross > 0)) fail(path, "Enter the weight in grams.");
  if (gross > MAX_WEIGHT) fail(path, `Weight is too large. The most one item can weigh is ${MAX_WEIGHT.toLocaleString("en-IN")} g.`);
  if (!(deduct >= 0)) fail(path, "Stone weight cannot be negative.");
  if (deduct >= gross) fail(path, "Stone weight must be less than gross weight.");
  if (!(purity > 0 && purity <= 100)) fail(path, "Purity must be between 0.01 and 100 percent.");
  if (!["xrf", "hallmark", "touchstone"].includes(source)) fail(path, "Choose how the purity was tested.");
  const d = { description, gross_weight: gross, deduct_weight: deduct, purity };
  await tx(async (q) => {
    await q(
      `insert into ticket_items (ticket_id, description, gross_weight, deduct_weight, purity, purity_source, stage)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [ticket.id, description, gross, deduct, purity, source, melt ? "melt" : "quote"],
    );
    await logEvent(q, ticket.id, user.id, melt ? "Melt result added" : "Item added", `${itemLine(d)}, tested by ${source}`);
    // A changed melt result has to be looked at again.
    if (melt) await q("update tickets set variance_approved_by = null, variance_note = null where id = $1", [ticket.id]);
  });
  revalidatePath(path);
  redirect(path);
}

export async function removeItem(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const stage = ticket.status === "melting" ? "melt" : "quote";
  const item = (await getItems(ticket.id)).find((it) => it.id === Number(form.get("item_id")) && it.stage === stage);
  if (item)
    await tx(async (q) => {
      await q("delete from ticket_items where id = $1 and ticket_id = $2", [item.id, ticket.id]);
      await logEvent(q, ticket.id, user.id, stage === "melt" ? "Melt result removed" : "Item removed", itemLine(item));
      if (stage === "melt") await q("update tickets set variance_approved_by = null, variance_note = null where id = $1", [ticket.id]);
    });
  revalidatePath(path);
  redirect(path);
}

function readSignature(form: FormData, path: string) {
  const signature = String(form.get("signature") ?? "");
  if (!signature.startsWith("data:image/png;base64,") || signature.length < 1500 || signature.length > 400_000)
    fail(path, "The customer's signature is missing.");
  if (form.get("declaration") !== "on") fail(path, "The customer must tick the declaration.");
  return signature;
}

/** Prices the items of one stage and stores the figures on them. Returns the total. */
async function freezeQuotes(q: Query, config: RateConfig, items: Item[]) {
  let total = 0;
  for (const it of items) {
    const calc = quoteItem(config, { netWeight: it.net_weight, purity: it.purity });
    total += calc.payout;
    await q("update ticket_items set calc = $1::text::jsonb, payout = $2 where id = $3", [JSON.stringify(calc), calc.payout, it.id]);
  }
  return total;
}

const sumPayout = (config: RateConfig, items: Item[]) =>
  items.reduce((s, it) => s + quoteItem(config, { netWeight: it.net_weight, purity: it.purity }).payout, 0);

/** How far the pure gold fell between the counter estimate and the melt result, in percent. */
function meltDrop(all: Item[]) {
  const fine = (stage: Item["stage"]) => stageTotals(all.filter((it) => it.stage === stage), 0).fine;
  return fineDropPercent(fine("quote"), fine("melt"));
}

/** Stops a signature while KYC, red flags, the PAN rule or a melt loss still need attention. */
async function mustBeClearToSign(ticket: Ticket, path: string, total: number, all: Item[], finalAfterMelt: boolean) {
  const [kyc, brand] = await Promise.all([getKyc(ticket.id), getBrand()]);
  const blockers = signBlockers({
    kyc, total, panGate: brand.panGate,
    flags: ticket.flags, flagsReviewed: ticket.flags_reviewed_by !== null,
    melt: finalAfterMelt
      ? { dropPercent: meltDrop(all), threshold: brand.varianceLimit, approved: ticket.variance_approved_by !== null }
      : undefined,
  });
  if (blockers.length > 0) fail(path, blockers[0]);
}

/**
 * Closes a ticket with the customer's signature.
 * Draft: the quote on today's rates is the final payout.
 * Melting: the melt results, priced on the rates the estimate was accepted at, are the final payout.
 */
export async function signTicket(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const melt = ticket.status === "melting";
  const signature = readSignature(form, path);
  const snap = melt ? await snapshotById(ticket.snapshot_id!) : await latestSnapshot();
  if (!snap) fail(path, "No rates are published yet.");
  const all = await getItems(ticket.id);
  const items = all.filter((it) => it.stage === (melt ? "melt" : "quote"));
  if (items.length === 0) fail(path, melt ? "Record the weight and purity after melting first." : "Add at least one item first.");
  const total = sumPayout(snap!.config, items);
  await mustBeClearToSign(ticket, path, total, all, melt);
  // The customer signs for the figures on screen. If they moved meanwhile, show the new quote first.
  if (snap!.id !== Number(form.get("snapshot_id")) || total !== Number(form.get("total")))
    fail(path, "The figures changed while this ticket was open. Review the updated quote and sign again.");
  await tx(async (q) => {
    await freezeQuotes(q, snap!.config, items);
    await logEvent(q, ticket.id, user.id, melt ? "Final payout accepted and signed" : "Quote accepted and signed", rupees(total));
    await q(
      `update tickets set status = 'signed', snapshot_id = $1, total = $2, signature = $3,
              signed_at = now(), verify_code = $4 where id = $5 and status = $6`,
      [snap!.id, total, signature, randomBytes(9).toString("base64url"), ticket.id, ticket.status],
    );
  });
  revalidatePath(path);
  redirect(path);
}

/** The customer accepts the counter figures as an estimate and agrees to the items being melted. */
export async function acceptEstimate(form: FormData) {
  const { user, ticket, path } = await openTicket(form);
  const signature = readSignature(form, path);
  const snap = await latestSnapshot();
  if (!snap) fail(path, "No rates are published yet.");
  const items = await getItems(ticket.id);
  if (items.length === 0) fail(path, "Add at least one item first.");
  const total = sumPayout(snap!.config, items);
  await mustBeClearToSign(ticket, path, total, items, false);
  if (snap!.id !== Number(form.get("snapshot_id")) || total !== Number(form.get("total")))
    fail(path, "Rates changed while this ticket was open. Review the updated estimate and sign again.");
  await tx(async (q) => {
    await freezeQuotes(q, snap!.config, items);
    await logEvent(q, ticket.id, user.id, "Estimate accepted, melting agreed", `Estimate Rs ${total.toLocaleString("en-IN")}`);
    await q(
      `update tickets set status = 'melting', snapshot_id = $1, estimate_total = $2, estimate_signature = $3,
              estimate_at = now() where id = $4 and status = 'draft'`,
      [snap!.id, total, signature, ticket.id],
    );
  });
  revalidatePath(path);
  redirect(path);
}

export async function declineTicket(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const melt = ticket.status === "melting";
  const snap = melt ? await snapshotById(ticket.snapshot_id!) : await latestSnapshot();
  const items = (await getItems(ticket.id)).filter((it) => it.stage === (melt ? "melt" : "quote"));
  // Keep the offer the customer walked away from, so lost deals can be reviewed.
  await tx(async (q) => {
    const total = snap ? await freezeQuotes(q, snap.config, items) : null;
    await logEvent(
      q, ticket.id, user.id,
      melt ? "Customer declined the final payout" : "Customer declined the quote",
      total === null ? "" : `Offer was Rs ${total.toLocaleString("en-IN")}${melt ? ". Melted gold returned to the customer." : ""}`,
    );
    await q("update tickets set status = 'declined', snapshot_id = $1, total = $2 where id = $3", [snap?.id ?? null, total, ticket.id]);
  });
  revalidatePath(path);
  redirect(path);
}

// ---------- red flags and approvals ----------

export async function saveFlags(form: FormData) {
  const { user, ticket, path } = await openTicket(form);
  const flags = Object.keys(FLAGS).filter((f) => form.get("flag_" + f) === "on");
  const note = String(form.get("flag_note") ?? "").trim().slice(0, 300);
  if (flags.length > 0 && note.length < 5) fail(path, "Describe what you noticed, so the reviewer knows what to check.");
  await tx(async (q) => {
    // Changing the flags always sends the ticket back for review.
    await q("update tickets set flags = $1::text::jsonb, flag_note = $2, flags_reviewed_by = null, flags_review_note = null where id = $3", [
      JSON.stringify(flags), flags.length > 0 ? note : null, ticket.id,
    ]);
    await logEvent(q, ticket.id, user.id, flags.length > 0 ? "Red flags recorded" : "Red flags cleared",
      flags.length > 0 ? `${flags.map((f) => FLAGS[f as keyof typeof FLAGS]).join(", ")}. ${note}` : "");
  });
  revalidatePath(path);
  redirect(path);
}

export async function reviewFlags(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft"], SENIOR);
  const note = String(form.get("review_note") ?? "").trim().slice(0, 300);
  if (ticket.flags.length === 0) fail(path, "There are no red flags to review.");
  if (note.length < 5) fail(path, "Say what you checked before allowing this purchase.");
  await tx(async (q) => {
    await q("update tickets set flags_reviewed_by = $1, flags_review_note = $2 where id = $3", [user.id, note, ticket.id]);
    await logEvent(q, ticket.id, user.id, "Red flags reviewed, purchase allowed", note);
  });
  revalidatePath(path);
  redirect(path);
}

export async function approveVariance(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["melting"], SENIOR);
  const note = String(form.get("variance_note") ?? "").trim().slice(0, 300);
  if (note.length < 5) fail(path, "Say why the melt loss is accepted, for example a second reading you took.");
  const drop = meltDrop(await getItems(ticket.id));
  await tx(async (q) => {
    await q("update tickets set variance_approved_by = $1, variance_note = $2 where id = $3", [user.id, note, ticket.id]);
    await logEvent(q, ticket.id, user.id, "Melt loss approved", `Pure gold fell ${drop.toFixed(2)}%. ${note}`);
  });
  revalidatePath(path);
  redirect(path);
}
