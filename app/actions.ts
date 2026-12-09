"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CAN_WRITE_TICKETS, ROLES, endSession, requireUser, startSession } from "@/lib/auth";
import { query, tx } from "@/lib/db";
import { DEFAULT_BRAND, getItems, getTicket, latestSnapshot } from "@/lib/data";
import { quoteItem, validateConfig, type RateConfig } from "@/lib/pricing";

const fail = (path: string, message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);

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
  await requireUser(["owner"]);
  const s = (k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
  const cashLimit = Number(form.get("cashLimit"));
  if (!s("brandName", 60)) fail("/app/settings", "Enter the trading name.");
  if (!(cashLimit >= 0 && cashLimit <= 200000)) fail("/app/settings", "Enter a valid cash limit.");
  const value = {
    brandName: s("brandName", 60),
    legalName: s("legalName", 80) || DEFAULT_BRAND.legalName,
    address: s("address", 200),
    phone: s("phone", 20),
    cashLimit: Math.round(cashLimit),
  };
  await query(
    "insert into settings (key, value) values ('brand', $1::text::jsonb) on conflict (key) do update set value = excluded.value",
    [JSON.stringify(value)],
  );
  revalidatePath("/", "layout");
  redirect("/app/settings?saved=1");
}

export async function createUser(form: FormData) {
  await requireUser(["owner"]);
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
  revalidatePath("/app/settings");
  redirect("/app/settings?saved=1");
}

export async function setUserActive(form: FormData) {
  const me = await requireUser(["owner"]);
  const id = Number(form.get("id"));
  const active = form.get("active") === "1";
  if (id === me.id) fail("/app/settings", "You cannot deactivate your own account.");
  await query("update users set active = $1 where id = $2", [active, id]);
  revalidatePath("/app/settings");
  redirect("/app/settings");
}

// ---------- tickets ----------

export async function createTicket(form: FormData) {
  const user = await requireUser(CAN_WRITE_TICKETS);
  const parsed = z
    .object({
      customer_name: z.string().trim().min(2).max(80),
      phone: z.string().trim().regex(/^[+0-9 ]{10,15}$/),
      source: z.enum(["walk-in", "whatsapp", "google", "referral", "instagram", "other"]),
      visit_type: z.enum(["shop", "doorstep"]),
      address: z.string().trim().max(300).optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) fail("/app/tickets/new", "Enter the customer's name and a valid phone number.");
  const d = parsed.data!;
  if (d.visit_type === "doorstep" && !d.address) fail("/app/tickets/new", "A doorstep visit needs an address.");
  const id = await tx(async (q) => {
    const [{ id }] = await q<{ id: number }>(
      `insert into tickets (customer_name, phone, source, visit_type, address, created_by)
       values ($1,$2,$3,$4,$5,$6) returning id`,
      [d.customer_name, d.phone, d.source, d.visit_type, d.address || null, user.id],
    );
    await q("update tickets set number = $1 where id = $2", ["GD-" + String(id).padStart(5, "0"), id]);
    return id;
  });
  redirect(`/app/tickets/${id}`);
}

async function draftTicket(form: FormData) {
  const user = await requireUser(CAN_WRITE_TICKETS);
  const id = Number(form.get("ticket_id"));
  const ticket = Number.isInteger(id) ? await getTicket(user, id) : null;
  if (!ticket) redirect("/app");
  if (ticket.status !== "draft") fail(`/app/tickets/${id}`, "This ticket is closed and cannot be changed.");
  return { user, ticket, path: `/app/tickets/${id}` };
}

export async function addItem(form: FormData) {
  const { ticket, path } = await draftTicket(form);
  const parsed = z
    .object({
      description: z.string().trim().min(2).max(80),
      gross_weight: z.coerce.number().positive().max(5000),
      deduct_weight: z.coerce.number().min(0).max(5000),
      purity: z.coerce.number().positive().max(100),
      purity_source: z.enum(["xrf", "hallmark", "touchstone"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) fail(path, "Check the item: description, weights and purity are required.");
  const d = parsed.data!;
  if (d.deduct_weight >= d.gross_weight) fail(path, "Stone weight must be less than gross weight.");
  await query(
    `insert into ticket_items (ticket_id, description, gross_weight, deduct_weight, purity, purity_source)
     values ($1,$2,$3,$4,$5,$6)`,
    [ticket.id, d.description, d.gross_weight, d.deduct_weight, d.purity, d.purity_source],
  );
  revalidatePath(path);
  redirect(path);
}

export async function removeItem(form: FormData) {
  const { ticket, path } = await draftTicket(form);
  await query("delete from ticket_items where id = $1 and ticket_id = $2", [Number(form.get("item_id")), ticket.id]);
  revalidatePath(path);
  redirect(path);
}

export async function declineTicket(form: FormData) {
  const { ticket, path } = await draftTicket(form);
  const snap = await latestSnapshot();
  const items = await getItems(ticket.id);
  // Keep the offer the customer walked away from, so lost deals can be reviewed.
  await tx(async (q) => {
    let total = 0;
    if (snap) {
      for (const it of items) {
        const calc = quoteItem(snap.config, { netWeight: it.net_weight, purity: it.purity });
        total += calc.payout;
        await q("update ticket_items set calc = $1::text::jsonb, payout = $2 where id = $3", [JSON.stringify(calc), calc.payout, it.id]);
      }
    }
    await q("update tickets set status = 'declined', snapshot_id = $1, total = $2 where id = $3", [
      snap?.id ?? null, snap ? total : null, ticket.id,
    ]);
  });
  revalidatePath(path);
  redirect(path);
}

export async function signTicket(form: FormData) {
  const { ticket, path } = await draftTicket(form);
  const signature = String(form.get("signature") ?? "");
  const shownSnapshot = Number(form.get("snapshot_id"));
  const shownTotal = Number(form.get("total"));
  if (!signature.startsWith("data:image/png;base64,") || signature.length < 1500 || signature.length > 400_000)
    fail(path, "The customer's signature is missing.");
  if (form.get("declaration") !== "on") fail(path, "The customer must confirm the ownership declaration.");
  const snap = await latestSnapshot();
  if (!snap) fail(path, "No rates are published yet.");
  const items = await getItems(ticket.id);
  if (items.length === 0) fail(path, "Add at least one item first.");
  const calcs = items.map((it) => quoteItem(snap!.config, { netWeight: it.net_weight, purity: it.purity }));
  const total = calcs.reduce((s, c) => s + c.payout, 0);
  // The customer signs for the figures on screen. If rates moved meanwhile, show the new quote first.
  if (snap!.id !== shownSnapshot || total !== shownTotal)
    fail(path, "Rates changed while this ticket was open. Review the updated quote and sign again.");
  await tx(async (q) => {
    for (let i = 0; i < items.length; i++)
      await q("update ticket_items set calc = $1::text::jsonb, payout = $2 where id = $3", [
        JSON.stringify(calcs[i]), calcs[i].payout, items[i].id,
      ]);
    await q(
      `update tickets set status = 'signed', snapshot_id = $1, total = $2, signature = $3,
              signed_at = now(), verify_code = $4 where id = $5 and status = 'draft'`,
      [snap!.id, total, signature, randomBytes(9).toString("base64url"), ticket.id],
    );
  });
  revalidatePath(path);
  redirect(path);
}
