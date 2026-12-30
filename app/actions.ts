"use server";

import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { CAN_WRITE_TICKETS, ROLES, SENIOR, endSession, requireUser, roleHome, startPending2fa, startSession, storeAccessProblem } from "@/lib/auth";
import { query, tx, type Query } from "@/lib/db";
import { getStore, writeStoreId } from "@/lib/scope";
import { DEFAULT_BRAND, draftSnapshot, getBrand, getCompliance, holdActive as rateHoldActive, getCustody, getItems, getKyc, holdMatch, listDevices, latestSnapshot, snapshotById, type Brand, type Item, type Ticket } from "@/lib/data";
import { financialYear, invoiceNumber } from "@/lib/books";
import { hasOpenDispute } from "@/lib/books-data";
import { stageTotals } from "@/lib/melt";
import { configForFine, fineGrams, quoteItem, validateConfig, type RateConfig } from "@/lib/pricing";
import { MELT_WAIT_MESSAGE, addDays, custodyWait } from "@/lib/compliance-rules";
import { FLAGS, densityOf, extraTestProblem, fineDropPercent, mobile, readingStats, scaleUsable, signBlockers, todayIST, weighProblem, xrfUsable, type ExtraTests } from "@/lib/rules";
import { custodyRisk, velocityForTicket, selfKeys } from "@/lib/watch";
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
  const [user] = await query<{ id: number; password_hash: string; totp_enabled: boolean; store_id: number | null; role: import("@/lib/rbac").Role }>(
    "select id, password_hash, totp_enabled, store_id, role from users where email = $1 and active",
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
  const lat = Number(form.get("lat")), lng = Number(form.get("lng"));
  const blocked = await storeAccessProblem(user.store_id, Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null);
  if (blocked) fail("/login", blocked);
  if (user.totp_enabled) {
    await startPending2fa(user.id);
    redirect("/login/2fa");
  }
  await startSession(user.id);
  redirect(roleHome(user.role));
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
  slabs: z.array(z.object({ from: z.number(), keep: z.number() })).max(12).optional(),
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
  if (!cfg.slabs || cfg.slabs.length === 0) delete cfg.slabs;
  const err = validateConfig(cfg);
  if (err) return err;
  const storeId = Number(form.get("store_id")) || await writeStoreId(user);
  await query("insert into rate_snapshots (config, created_by, store_id) values ($1::text::jsonb, $2, $3)", [JSON.stringify(cfg), user.id, storeId]);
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
  if (!(n("weighSpread") >= 0 && n("weighSpread") <= 5)) fail("/app/settings", "The weighing difference allowed is in grams, between 0 and 5.");
  if (!(n("readingSpread") >= 0 && n("readingSpread") <= 100)) fail("/app/settings", "The reading difference is in percentage points, between 0 and 100.");
  if (!(n("gstRate") >= 0 && n("gstRate") <= 28)) fail("/app/settings", "The GST rate is a percentage between 0 and 28.");
  if (!/^[0-9]{4,8}$/.test(s("hsnBullion", 8)) || !/^[0-9]{4,8}$/.test(s("hsnJewellery", 8))) fail("/app/settings", "An HSN code is 4 to 8 digits.");
  if (!/^[A-Za-z0-9]{1,6}$/.test(s("invoicePrefix", 6))) fail("/app/settings", "The invoice prefix is 1 to 6 letters or digits.");
  if (!(n("holdHours") >= 0 && n("holdHours") <= 72)) fail("/app/settings", "A rate hold lasts between 0 and 72 hours. 0 switches it off.");
  if (!(n("extraTestValue") >= 0)) fail("/app/settings", "Enter the item value above which extra tests are needed, or 0 to switch the rule off.");
  if (!(n("meltFee") >= 0 && n("meltFee") <= 100000)) fail("/app/settings", "Enter a melting charge between 0 and 1,00,000 rupees.");
  if (form.get("gstConfirmed") === "on" && !gstin) fail("/app/settings", "Enter the business GSTIN before switching on GST invoices.");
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
    weighSpread: Math.round(n("weighSpread") * 1000) / 1000,
    readingSpread: Math.round(n("readingSpread") * 100) / 100,
    gstRate: Math.round(n("gstRate") * 100) / 100,
    hsnBullion: s("hsnBullion", 8),
    hsnJewellery: s("hsnJewellery", 8),
    invoicePrefix: s("invoicePrefix", 6).toUpperCase(),
    gstConfirmed: form.get("gstConfirmed") === "on",
    holdHours: Math.round(n("holdHours")),
    extraTestValue: Math.round(n("extraTestValue")),
    meltFee: Math.round(n("meltFee")),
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
      role: z.enum(ROLES as unknown as [string, ...string[]]),
      password: z.string().min(10).max(100),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) fail("/app/settings", "Name, a valid email, a role and a password of 10+ characters are required.");
  const { name, email, role, password } = parsed.data!;
  const [exists] = await query("select 1 from users where email = $1", [email]);
  if (exists) fail("/app/settings", "That email already has an account.");
  const storeId = await writeStoreId(owner);
  const [{ id }] = await query<{ id: number }>(
    "insert into users (email, name, role, password_hash, store_id) values ($1,$2,$3,$4,$5) returning id",
    [email, name, role, await bcrypt.hash(password, 12), storeId],
  );
  await query("insert into user_stores (user_id, store_id) values ($1,$2) on conflict do nothing", [id, storeId]);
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
  pincode: z.string().trim().max(6).optional(),
  sell_reason: z.string().trim().max(40).optional(),
  utm_source: z.string().trim().max(80).optional(),
  utm_medium: z.string().trim().max(80).optional(),
  utm_campaign: z.string().trim().max(80).optional(),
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
  const pin = parsed.data.pincode ?? "";
  if (pin && !/^[1-9][0-9]{5}$/.test(pin)) return { error: "The PIN code is 6 digits." };
  return { data: { ...parsed.data, phone, pincode: pin } };
}

export type TicketFormState = { error: string; values: Record<string, string> } | null;

export async function createTicket(_prev: TicketFormState, form: FormData): Promise<TicketFormState> {
  const user = await requireUser(CAN_WRITE_TICKETS);
  const r = customerProblem(form);
  if (!r.data) {
    // Hand back what was typed, so nothing has to be entered twice.
    const values: Record<string, string> = {};
    for (const k of ["customer_name", "phone", "source", "visit_type", "address", "pincode", "sell_reason"]) values[k] = String(form.get(k) ?? "").slice(0, 300);
    return { error: r.error, values };
  }
  const d = r.data;
  const held = await holdMatch({ phone: d.phone, name: d.customer_name, address: d.address });
  if (held) {
    await audit(user.id, "Hold list match: ticket refused", `Phone ${d.phone}, name given ${d.customer_name}. Entry: ${held.note}`);
    const values: Record<string, string> = {};
    for (const k of ["customer_name", "phone", "source", "visit_type", "address", "pincode", "sell_reason"]) values[k] = String(form.get(k) ?? "").slice(0, 300);
    return { error: "This phone number is on the hold list. Do not buy from this person. Tell the owner now.", values };
  }
  const storeId = await writeStoreId(user);
  const consent = form.get("marketing_consent") === "on";
  const id = await tx(async (q) => {
    const [{ id }] = await q<{ id: number }>(
      `insert into tickets (customer_name, phone, source, visit_type, address, created_by, store_id,
                            pincode, sell_reason, marketing_consent, utm_source, utm_medium, utm_campaign)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
      [d.customer_name, d.phone, d.source, d.visit_type, d.address || null, user.id, storeId,
       d.pincode || "", (d.sell_reason ?? "").slice(0, 40), consent,
       (d.utm_source ?? "").slice(0, 80), (d.utm_medium ?? "").slice(0, 80), (d.utm_campaign ?? "").slice(0, 80)],
    );
    await q("update tickets set number = $1 where id = $2", ["GD-" + String(id).padStart(5, "0"), id]);
    await logEvent(q, id, user.id, "Ticket created", d.source);
    const [lead] = await q<{ id: number }>(
      "select id from leads where right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $1 and store_id = $2 order by id desc limit 1",
      [d.phone, storeId],
    );
    if (lead) await q("update leads set status = case when status = 'won' then status else 'booked' end, ticket_id = $1 where id = $2", [id, lead.id]);
    else await q(
      `insert into leads (store_id, name, phone, channel, source, status, ticket_id, marketing_consent, pincode, created_by)
       values ($1,$2,$3,$4,$5,'booked',$6,$7,$8,$9)`,
      [storeId, d.customer_name, d.phone, d.visit_type === "doorstep" ? "doorstep" : d.source === "whatsapp" ? "whatsapp" : "walkin", d.source, id, consent, d.pincode || "", user.id],
    );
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

export type ItemFormState = { error: string; values: Record<string, string> } | null;

const ITEM_KEYS = ["description", "gross_weight", "weigh_2", "deduct_weight", "purity", "purity_2", "purity_3", "purity_source", "scale_id", "xrf_id", "water_weight", "cut_test", "test_note", "huid"];

/** Reads a photo sent by PhotoInput. Null when it is missing or not a JPEG of a sane size. */
function readJpeg(raw: FormDataEntryValue | null) {
  const photo = String(raw ?? ""), prefix = "data:image/jpeg;base64,";
  if (!photo.startsWith(prefix) || photo.length > 900_000) return null;
  const b64 = photo.slice(prefix.length), bytes = Buffer.from(b64, "base64");
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  return { b64, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export async function addItem(_prev: ItemFormState, form: FormData): Promise<ItemFormState> {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const back = (error: string): ItemFormState => {
    const values: Record<string, string> = {};
    for (const k of ITEM_KEYS) values[k] = String(form.get(k) ?? "").slice(0, 100);
    return { error, values };
  };
  const melt = ticket.status === "melting";
  if (!melt && ticket.visit_type === "doorstep" && !ticket.visit_started_at)
    return back("Start the doorstep visit first: record where you are and take the photo with the customer.");
  const description = String(form.get("description") ?? "").trim();
  const gross = Number(form.get("gross_weight"));
  const second = Number(form.get("weigh_2"));
  const deduct = melt ? 0 : Number(form.get("deduct_weight") || 0);
  const source = String(form.get("purity_source") ?? "");
  const readings = ["purity", "purity_2", "purity_3"].map((k) => String(form.get(k) ?? "").trim()).filter(Boolean).map(Number);
  if (description.length < 2 || description.length > 80) return back("Describe the item in 2 to 80 characters.");
  if (!(gross > 0)) return back("Enter the weight in grams.");
  if (gross > MAX_WEIGHT) return back(`Weight is too large. The most one item can weigh is ${MAX_WEIGHT.toLocaleString("en-IN")} g.`);
  if (!(deduct >= 0)) return back("Stone weight cannot be negative.");
  if (deduct >= gross) return back("Stone weight must be less than gross weight.");
  if (readings.length === 0 || readings.some((r) => !(r > 0 && r <= 100))) return back("Each purity reading must be between 0.01 and 100 percent.");
  if (!["xrf", "hallmark", "touchstone"].includes(source)) return back("Choose how the purity was tested.");

  const [brand, devices, custody] = await Promise.all([getBrand(), listDevices(), melt ? getCustody(ticket.id) : []]);
  if (melt && !custody.some((c) => c.type === "sealed"))
    return back("Record the sealed bag number under Custody before entering a melt result.");
  if (melt) {
    const gate = await holdFor(ticket, false);
    if (gate.melted && gate.risk.flagged && !ticket.melt_hold_until && !ticket.lot_hold_until && ticket.hold_override_by == null) {
      await audit(user.id, "Flag after melting", `${ticket.number}: noted. No holding period was started.`);
    } else if (!gate.melted && gate.wait.blockMelt) {
      if (!gate.until && gate.policy.holdDays > 0) {
        const until = addDays(todayIST(), gate.policy.holdDays);
        await query(
          `update tickets set melt_hold_until = coalesce(melt_hold_until, now() + make_interval(days => $2)),
                              lot_hold_until = coalesce(lot_hold_until, $3::date)
            where id = $1 and hold_override_by is null`,
          [ticket.id, gate.policy.holdDays, until],
        );
        await audit(user.id, "Melt wait started", `${ticket.number}: ${gate.policy.holdDays} days. Not shown on the voucher.`);
      }
      return back(MELT_WAIT_MESSAGE);
    }
  }
  const weighing = weighProblem(gross, second, brand.weighSpread);
  if (weighing) return back(weighing);

  // Scales and XRF machines are enforced as soon as the owner has registered any.
  const today = todayIST();
  const scales = devices.filter((d) => d.kind === "scale" && d.active), xrfs = devices.filter((d) => d.kind === "xrf" && d.active);
  let scaleId: number | null = null, xrfId: number | null = null;
  if (scales.length > 0) {
    const scale = scales.find((d) => d.id === Number(form.get("scale_id")));
    if (!scale) return back("Choose the scale the item was weighed on.");
    if (!scaleUsable(scale, today)) return back(`The verification certificate of ${scale.label} has lapsed. Use a scale that is in date, or ask the owner to renew it.`);
    scaleId = scale.id;
  }
  if (source === "xrf" && xrfs.length > 0) {
    const xrf = xrfs.find((d) => d.id === Number(form.get("xrf_id")));
    if (!xrf) {
      return back(xrfs.some((d) => xrfUsable(d))
        ? "Choose the XRF machine that took the readings."
        : "No XRF machine has a passed calibration check on record. Ask the owner to record one in Settings, or choose the test method that was really used.");
    }
    if (!xrfUsable(xrf)) return back(`${xrf.label} has no passed calibration check on record. Ask the owner to record one in Settings.`);
    xrfId = xrf.id;
  }

  // Density and cut tests, for pieces worth enough that a plated or filled fake would hurt.
  const extra: ExtraTests = {};
  if (!melt) {
    const water = String(form.get("water_weight") ?? "").trim(), cut = String(form.get("cut_test") ?? ""), note = String(form.get("test_note") ?? "").trim().slice(0, 200);
    if (water) {
      const w = Number(water), dry = gross - deduct;
      if (!(w > 0 && w < dry)) return back("The weight in water must be more than 0 and less than the net weight.");
      extra.waterWeight = w;
      extra.density = densityOf(dry, w);
    }
    if (cut === "pass" || cut === "fail") extra.cut = cut;
    if (note) extra.note = note;
  }

  if (!form.get("item_photo")) return back(melt ? "Take a photo of the melted bar on the scale." : "Take a photo of the item on the scale.");
  const jpeg = readJpeg(form.get("item_photo"));
  if (!jpeg) return back("The photo could not be read. Take it again.");

  const { mean: purity, spread } = readingStats(readings);
  const d = { description, gross_weight: gross, deduct_weight: deduct, purity };
  await tx(async (q) => {
    const [{ id: fileId }] = await q<{ id: number }>(
      `insert into files (ticket_id, kind, mime, data, size, sha256, retain_until, uploaded_by)
       values ($1, 'item_photo', 'image/jpeg', decode($2, 'base64'), $3, $4, (now() + interval '8 years')::date, $5) returning id`,
      [ticket.id, jpeg.b64, jpeg.size, jpeg.sha256, user.id],
    );
    await q(
      `insert into ticket_items (ticket_id, description, gross_weight, deduct_weight, purity, purity_source, stage,
                                 weigh_2, scale_id, xrf_id, readings, photo_file, extra_tests, huid)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::text::jsonb,$12,$13::text::jsonb,$14)`,
      [ticket.id, description, gross, deduct, purity, source, melt ? "melt" : "quote", second, scaleId, xrfId, JSON.stringify(readings), fileId,
        Object.keys(extra).length > 0 ? JSON.stringify(extra) : null, String(form.get("huid") ?? "").trim().slice(0, 20) || null],
    );
    await logEvent(q, ticket.id, user.id, melt ? "Melt result added" : "Item added",
      `${itemLine(d)}, tested by ${source}${readings.length > 1 ? ` (${readings.length} readings, ${spread.toFixed(2)} points apart)` : ""}, second weighing ${second.toFixed(3)} g${extra.density ? `, density ${extra.density}` : ""}${extra.cut ? `, cut test ${extra.cut === "pass" ? "passed" : "FAILED"}` : ""}`);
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

/**
 * The rates for this ticket's bracket. The bracket is set by the pure gold weighed at the counter,
 * and stays the same for the melt result, so a melt loss cannot also push the customer into a worse bracket.
 */
const bracketRates = (config: RateConfig, all: Item[]) =>
  configForFine(config, fineGrams(all.filter((it) => it.stage === "quote").map((it) => ({ netWeight: it.net_weight, purity: it.purity }))));

const sumPayout = (config: RateConfig, items: Item[]) =>
  items.reduce((s, it) => s + quoteItem(config, { netWeight: it.net_weight, purity: it.purity }).payout, 0);

const indiaDay = (v: Date | string | null) =>
  v == null ? null : typeof v === "string" ? v.slice(0, 10) : new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(v);

/** Whether melt or a lot should wait. Dates stored on unflagged tickets are ignored. */
async function holdFor(ticket: Ticket, alreadyMelted: boolean) {
  const [policy, brand, kyc, items] = await Promise.all([getCompliance(), getBrand(), getKyc(ticket.id), getItems(ticket.id)]);
  const pieces = items.filter((it) => it.stage === "quote").map((it) => ({ gross: it.gross_weight }));
  const risk = await custodyRisk(query, ticket, kyc, pieces, policy, brand.cashLimit);
  const until = indiaDay(alreadyMelted ? ticket.lot_hold_until : (ticket.melt_hold_until ?? ticket.lot_hold_until));
  const wait = custodyWait({
    today: todayIST(), until, holdAll: policy.holdAll, flagged: risk.flagged,
    overridden: ticket.hold_override_by != null, alreadyMelted,
  });
  return { policy, risk, wait, until, melted: items.some((it) => it.stage === "melt") };
}

/** Stops a quote while a high-value item still lacks its density or cut test. */
function mustPassExtraTests(path: string, config: RateConfig, items: Item[], threshold: number) {
  const problem = extraTestProblem(
    items.map((it) => ({ ...it, payout: quoteItem(config, { netWeight: it.net_weight, purity: it.purity }).payout })), threshold);
  if (problem) fail(path, problem);
}

/** How far the pure gold fell between the counter estimate and the melt result, in percent. */
function meltDrop(all: Item[]) {
  const fine = (stage: Item["stage"]) => stageTotals(all.filter((it) => it.stage === stage), 0).fine;
  return fineDropPercent(fine("quote"), fine("melt"));
}

/** Stops a signature while KYC, red flags, the PAN rule or a melt loss still need attention. */
async function mustBeClearToSign(ticket: Ticket, path: string, total: number, all: Item[], finalAfterMelt: boolean) {
  const [kyc, brand, policy] = await Promise.all([getKyc(ticket.id), getBrand(), getCompliance()]);
  const quote = all.filter((it) => it.stage === "quote");
  const velocity = await velocityForTicket(query, ticket.id, selfKeys(ticket, kyc), quote.map((it) => ({ gross: it.gross_weight })), policy, brand.cashLimit);
  const blockers = signBlockers({
    kyc, total, panGate: brand.panGate, form97OnFile: !!kyc?.form97_file,
    flags: ticket.flags, flagsReviewed: ticket.flags_reviewed_by !== null,
    goldSource: ticket.gold_source, sourceRequired: true,
    velocityReview: velocity.needsReview && ticket.velocity_reviewed_by === null,
    melt: finalAfterMelt
      ? { dropPercent: meltDrop(all), threshold: brand.varianceLimit, approved: ticket.variance_approved_by !== null }
      : undefined,
  });
  if (blockers.length > 0) fail(path, blockers[0]);
  if (await hasOpenDispute(ticket.id)) fail(path, "A dispute is open on this ticket. The owner or a manager must close it before the customer signs.");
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
  const snap = melt ? await snapshotById(ticket.snapshot_id!) : await draftSnapshot(ticket);
  if (!snap) fail(path, "No rates are published yet.");
  const all = await getItems(ticket.id);
  const items = all.filter((it) => it.stage === (melt ? "melt" : "quote"));
  if (items.length === 0) fail(path, melt ? "Record the weight and purity after melting first." : "Add at least one item first.");
  const rates = bracketRates(snap!.config, all);
  const total = sumPayout(rates, items);
  await mustBeClearToSign(ticket, path, total, all, melt);
  if (!melt) mustPassExtraTests(path, rates, items, (await getBrand()).extraTestValue);
  // The customer signs for the figures on screen. If they moved meanwhile, show the new quote first.
  if (snap!.id !== Number(form.get("snapshot_id")) || total !== Number(form.get("total")))
    fail(path, "The figures changed while this ticket was open. Review the updated quote and sign again.");
  const store = ticket.store_id ? await getStore(ticket.store_id) : null;
  const prefix = !store || store.code === "GGN" ? "PV" : `${store.voucher_prefix}/${store.code}`;
  const gate = await holdFor(ticket, melt);
  let lotReady: string | null = null;
  if (gate.wait.blockLot) lotReady = gate.until ?? addDays(todayIST(), gate.policy.holdDays);
  else if (gate.wait.logAfterMelt) await audit(user.id, "Flag after melting", `${ticket.number}: noted at signature. No holding period was started.`);
  await tx(async (q) => {
    await freezeQuotes(q, rates, items);
    await logEvent(q, ticket.id, user.id, melt ? "Final payout accepted and signed" : "Quote accepted and signed", rupees(total));
    await q(
      `update tickets set status = 'signed', snapshot_id = $1, total = $2, signature = $3,
              signed_at = now(), verify_code = $4, lot_hold_until = $7::date,
              cctv_at = coalesce(cctv_at, now()), cctv_camera = coalesce(nullif(cctv_camera, ''), 'counter')
        where id = $5 and status = $6`,
      [snap!.id, total, signature, randomBytes(9).toString("base64url"), ticket.id, ticket.status, lotReady],
    );
    // One series per financial year. The lock keeps two signatures at the same moment from taking the same number.
    await q("lock table vouchers in exclusive mode");
    const fy = financialYear(todayIST());
    const [{ seq }] = await q<{ seq: number }>(
      "select coalesce(max(seq), 0)::int + 1 as seq from vouchers where fy = $1 and store_id is not distinct from $2",
      [fy, ticket.store_id],
    );
    await q("insert into vouchers (ticket_id, fy, seq, number, store_id) values ($1,$2,$3,$4,$5)", [
      ticket.id, fy, seq, invoiceNumber(prefix, fy, seq), ticket.store_id,
    ]);
    await q("update leads set status = 'won' where ticket_id = $1 and status <> 'lost'", [ticket.id]);
  });
  const origin = process.env.APP_URL?.replace(/\/$/, "") || "";
  const [signed] = await query<{ verify_code: string; phone: string; number: string; referral_code: string | null }>(
    "select verify_code, phone, number, referral_code from tickets where id = $1", [ticket.id],
  );
  if (signed?.verify_code) {
    const { sendSlipWhatsApp } = await import("@/lib/digest");
    await sendSlipWhatsApp(signed.phone, `${origin}/v/${signed.verify_code}`, signed.number ?? ticket.number ?? String(ticket.id));
  }
  if (signed?.referral_code) {
    const { accrueReferral } = await import("@/app/hq");
    await accrueReferral(ticket.id, signed.referral_code, total);
  }
  revalidatePath(path);
  redirect(path);
}

/** The customer accepts the counter figures as an estimate and agrees to the items being melted. */
export async function acceptEstimate(form: FormData) {
  const { user, ticket, path } = await openTicket(form);
  const signature = readSignature(form, path);
  const [snap, brand, policy] = await Promise.all([draftSnapshot(ticket), getBrand(), getCompliance()]);
  if (!snap) fail(path, "No rates are published yet.");
  const items = await getItems(ticket.id);
  if (items.length === 0) fail(path, "Add at least one item first.");
  const rates = bracketRates(snap!.config, items);
  const total = sumPayout(rates, items);
  await mustBeClearToSign(ticket, path, total, items, false);
  mustPassExtraTests(path, rates, items, brand.extraTestValue);
  // The melting charge is part of what the customer signs, so it must be the one shown on screen.
  if (brand.meltFee !== Number(form.get("melt_fee") ?? 0))
    fail(path, "The melting charge changed while this ticket was open. Review the terms and sign again.");
  if (snap!.id !== Number(form.get("snapshot_id")) || total !== Number(form.get("total")))
    fail(path, "Rates changed while this ticket was open. Review the updated estimate and sign again.");
  const gate = await holdFor(ticket, false);
  const waitDays = gate.wait.blockMelt ? policy.holdDays : 0;
  await tx(async (q) => {
    await freezeQuotes(q, rates, items);
    await logEvent(q, ticket.id, user.id, "Estimate accepted, melting agreed", `Estimate Rs ${total.toLocaleString("en-IN")}${brand.meltFee > 0 ? `. Melting charge of Rs ${brand.meltFee.toLocaleString("en-IN")} agreed if the final payout is refused` : ""}`);
    await q(
      `update tickets set status = 'melting', snapshot_id = $1, estimate_total = $2, estimate_signature = $3,
              estimate_at = now(), melt_fee = $5,
              melt_hold_until = case when $6::int > 0 then now() + make_interval(days => $6::int) else null end,
              cctv_at = coalesce(cctv_at, now()), cctv_camera = coalesce(nullif(cctv_camera, ''), 'counter')
        where id = $4 and status = 'draft'`,
      [snap!.id, total, signature, ticket.id, brand.meltFee, waitDays],
    );
    if (waitDays > 0) await audit(user.id, "Melt wait started", `${ticket.number}: ${waitDays} days. Not shown on the voucher.`, q);
  });
  revalidatePath(path);
  redirect(path);
}

export async function declineTicket(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const melt = ticket.status === "melting";
  const snap = melt ? await snapshotById(ticket.snapshot_id!) : await draftSnapshot(ticket);
  const all = await getItems(ticket.id);
  const items = all.filter((it) => it.stage === (melt ? "melt" : "quote"));
  // Melted gold cannot simply walk out: the customer signs for what was handed back.
  const handBack = melt && items.length > 0;
  const signature = handBack ? readSignature(form, path) : null;
  const reason = String(form.get("reason") ?? "").trim().slice(0, 300);
  if (handBack && reason.length < 5) fail(path, "Write why the customer refused the final payout.");
  // A charge can only be taken if the customer agreed to it when signing the estimate.
  const agreedFee = ticket.melt_fee ?? 0, feeChoice = String(form.get("fee_action") ?? ""), feeMode = String(form.get("fee_mode") ?? "");
  let fee = 0;
  if (feeChoice === "collected") {
    if (!handBack || agreedFee <= 0) fail(path, "No melting charge was agreed when the customer signed the estimate, so none can be taken.");
    if (!["cash", "upi"].includes(feeMode)) fail(path, "Choose how the melting charge was paid.");
    fee = agreedFee;
  } else if (handBack && agreedFee > 0) {
    if (feeChoice !== "waived") fail(path, "Say whether the melting charge was collected or waived.");
    if (!SENIOR.includes(user.role)) fail(path, "Only the owner or a manager can waive the melting charge.");
  }
  const weight = items.reduce((s, it) => s + it.net_weight, 0);
  // Keep the offer the customer walked away from, so lost deals can be reviewed.
  await tx(async (q) => {
    if (handBack) {
      const [open] = await q<{ id: number }>("select id from disputes where ticket_id = $1 and resolution is null", [ticket.id]);
      if (open) {
        await q("update disputes set resolution = 'returned', resolution_note = $1, return_signature = $2, resolved_by = $3, resolved_at = now(), fee_charged = $5, fee_mode = $6 where id = $4",
          [reason, signature, user.id, open.id, fee, fee > 0 ? feeMode : null]);
      } else {
        await q(
          `insert into disputes (ticket_id, type, reason, resolution, resolution_note, return_signature, opened_by, resolved_by, resolved_at, fee_charged, fee_mode)
           values ($1,'refused_after_melt',$2,'returned',$2,$3,$4,$4,now(),$5,$6)`, [ticket.id, reason, signature, user.id, fee, fee > 0 ? feeMode : null]);
      }
      await q("insert into custody_events (ticket_id, type, note, user_id) values ($1,'returned',$2,$3)",
        [ticket.id, `Melted gold, ${weight.toFixed(3)} g, handed back to the customer, who signed for it`, user.id]);
    }
    const total = snap ? await freezeQuotes(q, bracketRates(snap.config, all), items) : null;
    await logEvent(
      q, ticket.id, user.id,
      melt ? "Customer declined the final payout" : "Customer declined the quote",
      total === null ? "" : `Offer was Rs ${total.toLocaleString("en-IN")}${handBack ? `. ${weight.toFixed(3)} g of melted gold returned; the customer signed for it. ${fee > 0 ? `Melting charge Rs ${fee.toLocaleString("en-IN")} taken by ${feeMode}. ` : agreedFee > 0 ? "Melting charge waived. " : ""}Reason: ${reason}` : melt ? ". Gold returned to the customer." : ""}`,
    );
    await q("update tickets set status = 'declined', snapshot_id = $1, total = $2 where id = $3", [snap?.id ?? null, total, ticket.id]);
  });
  revalidatePath(path);
  redirect(path);
}

// ---------- red flags and approvals ----------

export async function saveFlags(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const flags = Object.keys(FLAGS).filter((f) => form.get("flag_" + f) === "on");
  const note = String(form.get("flag_note") ?? "").trim().slice(0, 300);
  if (flags.length > 0 && note.length < 5) fail(path, "Describe what you noticed, so the reviewer knows what to check.");
  const gate = await holdFor(ticket, false);
  const days = flags.length > 0 && !gate.melted ? (await getCompliance()).holdDays : 0;
  await tx(async (q) => {
    // Changing the flags always sends the ticket back for review.
    await q("update tickets set flags = $1::text::jsonb, flag_note = $2, flags_reviewed_by = null, flags_review_note = null where id = $3", [
      JSON.stringify(flags), flags.length > 0 ? note : null, ticket.id,
    ]);
    if (flags.length > 0 && gate.melted) {
      await audit(user.id, "Flag after melting", `${ticket.number}: noted. No holding period was started.`, q);
    } else if (days > 0 && ticket.hold_override_by == null) {
      await q(
        `update tickets set melt_hold_until = coalesce(melt_hold_until, now() + make_interval(days => $2)),
                            lot_hold_until = coalesce(lot_hold_until, $3::date)
          where id = $1`,
        [ticket.id, days, addDays(todayIST(), days)],
      );
      await audit(user.id, "Melt wait started", `${ticket.number}: ${days} days. Not shown on the voucher.`, q);
    }
    await logEvent(q, ticket.id, user.id, flags.length > 0 ? "Red flags recorded" : "Red flags cleared",
      flags.length > 0 ? note : "");
  });
  revalidatePath(path);
  redirect(path);
}

export async function reviewFlags(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"], SENIOR);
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

// ---------- doorstep visits and rate holds ----------

/** Starts a doorstep visit: where the agent is, and a photo of the agent with the customer. */
export async function startVisit(form: FormData) {
  const { user, ticket, path } = await openTicket(form);
  if (ticket.visit_type !== "doorstep") fail(path, "This ticket is not a doorstep visit.");
  if (ticket.visit_started_at) fail(path, "This visit has already been started.");
  const lat = Number(form.get("lat")), lng = Number(form.get("lng")), accuracy = Number(form.get("accuracy"));
  const located = form.get("lat") !== "" && form.get("lat") !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0);
  const why = String(form.get("no_location") ?? "").trim().slice(0, 200);
  if (!located && why.length < 5) fail(path, "Record your location, or write why the phone could not give one.");
  if (form.get("id_holder") !== "on") fail(path, "Confirm that the person selling is the person on the ID. If not, do not buy.");
  const jpeg = readJpeg(form.get("visit_selfie"));
  if (!jpeg) fail(path, "Take the photo of yourself with the customer.");
  await tx(async (q) => {
    const [{ id: fileId }] = await q<{ id: number }>(
      `insert into files (ticket_id, kind, mime, data, size, sha256, retain_until, uploaded_by)
       values ($1, 'visit_selfie', 'image/jpeg', decode($2, 'base64'), $3, $4, (now() + interval '8 years')::date, $5) returning id`,
      [ticket.id, jpeg!.b64, jpeg!.size, jpeg!.sha256, user.id],
    );
    await q(
      "update tickets set visit_started_at = now(), visit_lat = $1, visit_lng = $2, visit_accuracy = $3, visit_no_location = $4, visit_selfie = $5 where id = $6",
      [located ? lat : null, located ? lng : null, located && accuracy > 0 ? Math.round(accuracy) : null, located ? null : why, fileId, ticket.id],
    );
    await logEvent(q, ticket.id, user.id, "Doorstep visit started",
      located ? `At ${lat.toFixed(5)}, ${lng.toFixed(5)}${accuracy > 0 ? `, within ${Math.round(accuracy)} m` : ""}. Photo with the customer taken` : `No location: ${why}. Photo with the customer taken`);
  });
  revalidatePath(path);
  redirect(path);
}

/** Keeps today's rates for this ticket for the number of hours the owner allows. Once per ticket. */
export async function holdRate(form: FormData) {
  const { user, ticket, path } = await openTicket(form);
  const [brand, snap, items] = await Promise.all([getBrand(), latestSnapshot(ticket.store_id), getItems(ticket.id)]);
  if (!(brand.holdHours > 0)) fail(path, "Rate holds are switched off.");
  if (ticket.hold_until) fail(path, "The rate has already been held once on this ticket.");
  if (!snap) fail(path, "No rates are published yet.");
  if (items.length === 0) fail(path, "Add at least one item first.");
  const total = sumPayout(bracketRates(snap!.config, items), items);
  await tx(async (q) => {
    await q("update tickets set hold_snapshot_id = $1, hold_until = now() + make_interval(hours => $2), hold_by = $3 where id = $4 and status = 'draft'",
      [snap!.id, brand.holdHours, user.id, ticket.id]);
    await logEvent(q, ticket.id, user.id, "Rate held", `For ${brand.holdHours} hours at the 24K rate of Rs ${snap!.config.marketRate}. Quote ${rupees(total)}`);
  });
  revalidatePath(path);
  redirect(path);
}

/** Ends a rate hold early. The ticket goes back to today's rates. */
export async function releaseHold(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft"], SENIOR);
  if (!rateHoldActive(ticket)) fail(path, "There is no running rate hold on this ticket.");
  await tx(async (q) => {
    await q("update tickets set hold_until = now() where id = $1 and status = 'draft'", [ticket.id]);
    await logEvent(q, ticket.id, user.id, "Rate hold ended early");
  });
  revalidatePath(path);
  redirect(path);
}
