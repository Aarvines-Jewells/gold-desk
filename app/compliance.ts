"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { CAN_PAY, SENIOR, requireUser } from "@/lib/auth";
import { cashPaid, earlierKyc, getBrand, getCompliance, getKyc, holdMatch, otherNamesOnAccount } from "@/lib/data";
import { selfKeys, velocityForTicket, cashAcrossPerson, ticketsMatchingHold } from "@/lib/watch";
import { hasOpenDispute } from "@/lib/books-data";
import { query, tx } from "@/lib/db";
import { CUSTODY, ID_TYPES, PAY_MODES, kycMissing, kycProblem, mask, mobile, paymentProblem, phoneKey, sameName, todayIST, type KycInput, type PayInput } from "@/lib/rules";
import { writeStoreId } from "@/lib/scope";
import { audit, fail, logEvent, openTicket, rupees } from "@/lib/server";

export type FormState = { error: string; values: Record<string, string> } | null;

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);

/** Hands back what was typed, so a rejected form does not have to be filled in again. */
function typed(form: FormData, keys: string[]) {
  const values: Record<string, string> = {};
  for (const k of keys) values[k] = String(form.get(k) ?? "").slice(0, 300);
  return values;
}

// ---------- KYC ----------

const KYC_KEYS = ["legal_name", "dob", "address", "id_type", "id_number", "aadhaar_last4", "aadhaar_consent", "data_consent", "original_seen"];
const MAX_PHOTO = 900_000; // characters of base64, about 650 KB

/** A photo sent by the browser as a JPEG data URL. Returns the base64 body, null when none was sent, or an error. */
function readPhoto(form: FormData, key: string): { b64: string | null; error?: string } {
  const v = String(form.get(key) ?? "");
  if (!v) return { b64: null };
  const prefix = "data:image/jpeg;base64,";
  if (!v.startsWith(prefix) || v.length > MAX_PHOTO) return { b64: null, error: "A photo could not be read. Take it again." };
  const b64 = v.slice(prefix.length);
  const head = Buffer.from(b64.slice(0, 8), "base64");
  if (head[0] !== 0xff || head[1] !== 0xd8) return { b64: null, error: "A photo could not be read. Take it again." };
  return { b64 };
}

/** Optional photograph of a purchase bill. Stored with the ticket. It is not shown to the customer. */
export async function saveBill(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const photo = readPhoto(form, "bill");
  const b64 = photo.b64;
  if (photo.error || !b64) {
    fail(path, photo.error ?? "Take a photo of the bill.");
    return;
  }
  const sha = createHash("sha256").update(Buffer.from(b64, "base64")).digest("hex");
  await tx(async (q) => {
    const [{ id }] = await q<{ id: number }>(
      `insert into files (ticket_id, kind, mime, data, size, sha256, retain_until, uploaded_by)
       values ($1, 'bill', 'image/jpeg', decode($2, 'base64'), $3, $4, (now() + interval '8 years')::date, $5) returning id`,
      [ticket.id, b64, Buffer.from(b64, "base64").length, sha, user.id],
    );
    await q("update tickets set bill_file = $1 where id = $2", [id, ticket.id]);
    await logEvent(q, ticket.id, user.id, "Purchase bill photo saved", "");
  });
  revalidatePath(path);
  redirect(path);
}

export async function saveKyc(_prev: FormState, form: FormData): Promise<FormState> {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting", "signed"]);
  const back = (error: string): FormState => ({ error, values: typed(form, KYC_KEYS) });
  const existing = await getKyc(ticket.id);
  // Once a customer has signed on the strength of a checked identity, that record stays as it was.
  if (ticket.status !== "draft" && kycMissing(existing).length === 0) return back("KYC on this ticket is complete and can no longer be changed.");

  const k: KycInput = {
    legal_name: text(form, "legal_name", 80),
    dob: text(form, "dob", 10),
    address: text(form, "address", 300),
    id_type: text(form, "id_type", 20),
    id_number: text(form, "id_number", 30).toUpperCase().replace(/\s+/g, ""),
    aadhaar_last4: text(form, "aadhaar_last4", 20).replace(/\s+/g, ""),
    aadhaar_consent: form.get("aadhaar_consent") === "on",
    data_consent: form.get("data_consent") === "on",
  };
  const problem = kycProblem(k, todayIST());
  if (problem) return back(problem);

  const idPhoto = readPhoto(form, "id_image"), facePhoto = readPhoto(form, "customer_photo");
  if (idPhoto.error || facePhoto.error) return back(idPhoto.error ?? facePhoto.error!);
  const seen = form.get("original_seen") === "on";
  if (seen && !(idPhoto.b64 || existing?.id_file)) return back("Take a photo of the ID before confirming that you saw the original.");
  if (seen && !(facePhoto.b64 || existing?.photo_file)) return back("Take a photo of the customer before confirming the check.");

  const held = await holdMatch({ phone: ticket.phone, idNumber: k.id_number, name: k.legal_name, address: k.address });
  if (held) {
    await audit(user.id, "Hold list match on KYC", `${ticket.number}: ${k.legal_name}, ID ending ${k.id_number.slice(-4)}. Entry: ${held.note}`);
    return back("This person is on the hold list. Do not buy from them. Tell the owner now.");
  }

  await tx(async (q) => {
    const store = async (kind: "id_image" | "customer_photo", b64: string | null) => {
      if (!b64) return null;
      const bytes = Buffer.from(b64, "base64");
      const [{ id }] = await q<{ id: number }>(
        `insert into files (ticket_id, kind, mime, data, size, sha256, retain_until, uploaded_by)
         values ($1, $2, 'image/jpeg', decode($3, 'base64'), $4, $5, (now() + interval '8 years')::date, $6) returning id`,
        [ticket.id, kind, b64, bytes.length, createHash("sha256").update(bytes).digest("hex"), user.id],
      );
      return id;
    };
    const idFile = (await store("id_image", idPhoto.b64)) ?? existing?.id_file ?? null;
    const photoFile = (await store("customer_photo", facePhoto.b64)) ?? existing?.photo_file ?? null;
    let panStatus = "", panName = "", panProvider = "";
    if (k.id_type === "pan") {
      const { verifyPan } = await import("@/lib/providers");
      const pan = await verifyPan(k.id_number, k.legal_name);
      panStatus = pan.status; panName = pan.name; panProvider = pan.provider;
    }
    await q(
      `insert into ticket_kyc (ticket_id, legal_name, dob, address, id_type, id_number, aadhaar_last4, aadhaar_consent,
                               data_consent, id_file, photo_file, verified_by, verified_at, pan_status, pan_name, pan_provider, pan_checked_at)
       values ($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10,$11,$12, case when $12::int is null then null else now() end, $13, $14, $15, case when $13 = '' then null else now() end)
       on conflict (ticket_id) do update set
         legal_name = excluded.legal_name, dob = excluded.dob, address = excluded.address, id_type = excluded.id_type,
         id_number = excluded.id_number, aadhaar_last4 = excluded.aadhaar_last4, aadhaar_consent = excluded.aadhaar_consent,
         data_consent = excluded.data_consent, id_file = excluded.id_file, photo_file = excluded.photo_file,
         verified_by = excluded.verified_by, verified_at = excluded.verified_at, updated_at = now(),
         pan_status = excluded.pan_status, pan_name = excluded.pan_name, pan_provider = excluded.pan_provider, pan_checked_at = excluded.pan_checked_at`,
      [ticket.id, k.legal_name, k.dob, k.address, k.id_type, k.id_number, k.aadhaar_last4 || null,
       k.aadhaar_consent && !!k.aadhaar_last4, k.data_consent, idFile, photoFile, seen ? user.id : null, panStatus, panName, panProvider],
    );
    const complete = seen && idFile && photoFile;
    await logEvent(q, ticket.id, user.id, complete ? "KYC completed" : "KYC details saved",
      `${k.legal_name}, ${ID_TYPES[k.id_type as keyof typeof ID_TYPES]} ending ${k.id_number.slice(-4)}${complete ? ", original ID seen" : ""}`);
  });
  revalidatePath(path);
  redirect(path);
}

/**
 * A returning customer: the complete KYC from their last visit is put on this ticket, photos included,
 * once staff confirm it is the same person. Nothing is typed or photographed again.
 */
export async function reuseKyc(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting", "signed"]);
  if (await getKyc(ticket.id)) fail(`${path}#kyc`, "This ticket already has KYC details. Change them in the form below.");
  const saved = await earlierKyc(ticket);
  if (!saved) fail(`${path}#kyc`, "No saved KYC was found for this phone number. Fill in the form.");
  if (form.get("same_person") !== "on") fail(`${path}#kyc`, "Tick the box to confirm this is the same customer as the saved record.");

  const held = await holdMatch({ phone: ticket.phone, idNumber: saved!.id_number, name: saved!.legal_name, address: saved!.address });
  if (held) {
    await audit(user.id, "Hold list match on KYC", `${ticket.number}: ${saved!.legal_name}, ID ending ${saved!.id_number.slice(-4)}. Entry: ${held.note}`);
    fail(path, "This person is on the hold list. Do not buy from them. Tell the owner now.");
  }
  await tx(async (q) => {
    await q(
      `insert into ticket_kyc (ticket_id, legal_name, dob, address, id_type, id_number, aadhaar_last4, aadhaar_consent,
                               data_consent, id_file, photo_file, form97_file, verified_by, verified_at)
       select $1, legal_name, dob, address, id_type, id_number, aadhaar_last4, aadhaar_consent, true, id_file, photo_file, form97_file, $2, now()
         from ticket_kyc where ticket_id = $3`,
      [ticket.id, user.id, saved!.ticket_id],
    );
    await logEvent(q, ticket.id, user.id, "KYC reused from an earlier visit",
      `${saved!.legal_name}, ${ID_TYPES[saved!.id_type]} ending ${saved!.id_number.slice(-4)}, saved on ${saved!.number}. Same customer confirmed by staff.`);
  });
  revalidatePath(path);
  redirect(path);
}

/** A photo of the signed Form 97. Allowed while the ticket is still open, even after the rest of KYC is locked. */
export async function uploadForm97(_prev: FormState, form: FormData): Promise<FormState> {
  const { user, ticket, path } = await openTicket(form, ["draft", "melting"]);
  const existing = await getKyc(ticket.id);
  if (!existing) return { error: "Save the customer's KYC before attaching Form 97.", values: {} };
  const photo = readPhoto(form, "form97");
  if (photo.error || !photo.b64) return { error: photo.error ?? "Take a photo of the signed Form 97.", values: {} };
  await tx(async (q) => {
    const bytes = Buffer.from(photo.b64!, "base64");
    const [{ id }] = await q<{ id: number }>(
      `insert into files (ticket_id, kind, mime, data, size, sha256, retain_until, uploaded_by)
       values ($1, 'form97', 'image/jpeg', decode($2, 'base64'), $3, $4, (now() + interval '8 years')::date, $5) returning id`,
      [ticket.id, photo.b64, bytes.length, createHash("sha256").update(bytes).digest("hex"), user.id],
    );
    await q("update ticket_kyc set form97_file = $1, updated_at = now() where ticket_id = $2", [id, ticket.id]);
    await logEvent(q, ticket.id, user.id, "Form 97 filed", "Signed declaration photographed");
  });
  revalidatePath(path);
  redirect(path);
}

// ---------- payments ----------

const PAY_KEYS = ["mode", "amount", "holder_name", "ifsc", "upi_id", "utr", "exception_reason"];

export async function recordPayment(_prev: FormState, form: FormData): Promise<FormState> {
  const { user, ticket, path } = await openTicket(form, ["signed"], CAN_PAY);
  const back = (error: string): FormState => ({ error, values: typed(form, PAY_KEYS) });
  const [kyc, brand, policy] = await Promise.all([getKyc(ticket.id), getBrand(), getCompliance()]);
  if (!kyc || kycMissing(kyc).length > 0) return back("Complete the customer's KYC before paying.");

  const p: PayInput = {
    mode: text(form, "mode", 10),
    amount: Number(text(form, "amount", 12)),
    holder_name: text(form, "holder_name", 80),
    account_no: text(form, "account_no", 20).replace(/\s+/g, ""),
    account_no2: text(form, "account_no2", 20).replace(/\s+/g, ""),
    ifsc: text(form, "ifsc", 11).toUpperCase(),
    upi_id: text(form, "upi_id", 130),
    utr: text(form, "utr", 30).toUpperCase(),
  };
  const reason = text(form, "exception_reason", 300);
  const cash = p.mode === "cash", upi = p.mode === "upi";
  if (!cash && form.get("live_payout") === "on" && !p.utr) p.utr = "PENDING";
  const total = ticket.total ?? 0;

  const error = await tx(async (q): Promise<string | null> => {
    // One payment at a time per ticket, so two people cannot both pay the same balance.
    await q("select id from tickets where id = $1 for update", [ticket.id]);
    const [{ paid }] = await q<{ paid: number }>(
      "select coalesce(sum(amount), 0)::int as paid from payments where ticket_id = $1 and reversed_at is null", [ticket.id]);
    if (await hasOpenDispute(ticket.id, q)) return "A dispute is open on this ticket. Payout is on hold until the owner or a manager closes it.";
    const problem = paymentProblem(p, total - paid);
    if (problem) return problem;
    const { payoutNeedsApproval } = await import("@/lib/approvals-data");
    if (await payoutNeedsApproval(user.role, p.amount, ticket.store_id)) {
      const [ok] = await q(
        `select 1 from approvals where kind = 'payout' and ref_id = $1 and amount = $2 and status = 'approved' order by id desc limit 1`,
        [ticket.id, p.amount],
      );
      if (!ok) {
        const { queueApproval } = await import("@/lib/approvals-data");
        await queueApproval(q, { kind: "payout", storeId: ticket.store_id, amount: p.amount, makerId: user.id, refTable: "tickets", refId: ticket.id, note: ticket.number ?? "" });
        return "This payout is above your limit. It is waiting in Approvals for a checker.";
      }
    }

    let matched = true;
    if (cash) {
      const photo = kyc.photo_file
        ? (await q<{ sha256: string }>("select sha256 from files where id = $1", [kyc.photo_file]))[0]?.sha256
        : null;
      const self = selfKeys(ticket, kyc, photo);
      const velocity = await velocityForTicket(q, ticket.id, self, [], policy, brand.cashLimit);
      if (velocity.blockCash) return "Cash is not allowed for this seller. Pay by bank transfer or UPI to their own account, or decline the purchase.";
      const across = await cashAcrossPerson(q, self, policy);
      const before = { today: Math.max((await cashPaid(q, ticket.phone, kyc.id_number)).today, across.today), total: across.days30 };
      const room = Math.max(0, brand.cashLimit - before.today);
      if (p.amount > room)
        return room === 0
          ? `No more cash can be paid to this customer today: the limit of ${rupees(brand.cashLimit)} a day is used up. Pay by bank transfer or UPI.`
          : `Only ${rupees(room)} more can be paid in cash to this customer today (limit ${rupees(brand.cashLimit)} a day across all their tickets). Pay the rest by bank transfer or UPI.`;
      const month = across.days30 + p.amount;
      if (month >= policy.pmlaWarn)
        await audit(user.id, month >= policy.pmlaAlert ? "Monthly cash alert" : "Monthly cash warning", `${kyc.legal_name} (${ticket.number}): cash in 30 days is now ${rupees(month)}. 7-day cash ${rupees(across.days7)}.`, q);
    } else {
      if (form.get("name_checked") !== "on") return "Tick that you checked the account holder's name shown by the bank or UPI app.";
      const accountNo = upi ? null : p.account_no, upiId = upi ? p.upi_id : null;
      const held = await holdMatch({ accountNo: accountNo ?? undefined, name: kyc?.legal_name, phone: ticket.phone, address: kyc?.address });
      if (held) {
        await audit(user.id, "Hold list match on payment", `${ticket.number}: account ending ${accountNo!.slice(-4)}. Entry: ${held.note}`, q);
        return "This bank account is on the hold list. Do not pay. Tell the owner now.";
      }
      if (p.utr !== "PENDING") {
        const [dup] = await q("select 1 from payments where utr = $1", [p.utr]);
        if (dup) return "That bank reference (UTR) is already recorded on a payment. Check the reference.";
      }
      matched = sameName(p.holder_name, kyc.legal_name);
      if (!upi) {
        const { pennyDrop, namesClose } = await import("@/lib/providers");
        const penny = await pennyDrop(p.account_no, p.ifsc, kyc.legal_name);
        if (penny.name && !namesClose(penny.name, kyc.legal_name) && user.role !== "owner")
          return `Penny-drop returned ${penny.name}, which does not match ${kyc.legal_name}.`;
        if (penny.ok && penny.name) matched = matched && namesClose(penny.name, kyc.legal_name);
      }
      if (form.get("live_payout") === "on" && (p.mode === "imps" || p.mode === "neft" || p.mode === "rtgs" || p.mode === "upi")) {
        const { sendPayout } = await import("@/lib/providers");
        const sent = await sendPayout({
          amount: p.amount, mode: p.mode as "imps" | "neft" | "rtgs" | "upi",
          account: p.account_no, ifsc: p.ifsc, upi: p.upi_id, name: kyc.legal_name, ref: `${ticket.id}-${Date.now()}`,
        });
        if (!sent.ok) return sent.error ?? "The payout provider did not send the money.";
        p.utr = sent.utr;
        const [dupLive] = await q("select 1 from payments where utr = $1", [p.utr]);
        if (dupLive) return "That bank reference (UTR) is already recorded on a payment. Check the reference.";
      }
      const others = (await otherNamesOnAccount(q, ticket.id, accountNo, upiId)).filter((n) => !sameName(n, kyc.legal_name));
      if (!matched || others.length > 0) {
        const why = !matched
          ? `The account is in the name of ${p.holder_name}, but the customer's ID says ${kyc.legal_name}.`
          : `This account was already used to pay a different customer (${others.join(", ")}).`;
        if (user.role !== "owner") return `${why} Payouts go only to the customer's own account. Only the owner can allow an exception.`;
        if (reason.length < 5) return `${why} To allow this as the owner, give the reason below (for example a joint account with a spouse).`;
      }
    }

    await q(
      `insert into payments (ticket_id, mode, amount, holder_name, account_no, ifsc, upi_id, utr, name_matched,
                             exception_reason, phone_key, id_key, paid_by, store_id, penny_status, payout_provider)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [ticket.id, p.mode, p.amount, cash ? null : p.holder_name, cash || upi ? null : p.account_no, cash || upi ? null : p.ifsc,
       upi ? p.upi_id : null, cash ? null : p.utr, matched, !cash && reason ? reason : null, phoneKey(ticket.phone), kyc.id_number, user.id, ticket.store_id,
       cash ? "" : "checked", cash ? "" : "manual"],
    );
    const to = cash ? "" : upi ? ` to ${p.upi_id}` : ` to account ending ${p.account_no.slice(-4)}`;
    await logEvent(q, ticket.id, user.id, "Payment recorded",
      `${rupees(p.amount)} by ${PAY_MODES[p.mode as keyof typeof PAY_MODES]}${to}${cash ? "" : `, ref ${p.utr}`}${!cash && reason ? `. Exception allowed: ${reason}` : ""}`);
    if (paid + p.amount === total) {
      await logEvent(q, ticket.id, user.id, "Paid in full", rupees(total));
      const [store] = await q<{ google_review_url: string }>("select google_review_url from stores where id = $1", [ticket.store_id]);
      if (store?.google_review_url) {
        const { sendReviewWhatsApp } = await import("@/lib/digest");
        await sendReviewWhatsApp(ticket.phone, store.google_review_url);
      }
    }
    return null;
  });
  if (error) return back(error);
  revalidatePath("/app", "layout");
  redirect(path);
}

export async function reversePayment(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["signed"], ["owner"]);
  const id = Number(form.get("payment_id"));
  const reason = text(form, "reverse_reason", 200);
  if (reason.length < 5) fail(path, "Say why this payment is being reversed, for example the transfer failed.");
  await tx(async (q) => {
    const [row] = await q<{ amount: number; mode: string }>(
      `update payments set reversed_at = now(), reversed_by = $1, reverse_reason = $2
        where id = $3 and ticket_id = $4 and reversed_at is null returning amount, mode`,
      [user.id, reason, id, ticket.id],
    );
    if (row) await logEvent(q, ticket.id, user.id, "Payment reversed", `${rupees(row.amount)} by ${row.mode}. ${reason}`);
  });
  revalidatePath("/app", "layout");
  redirect(path);
}

// ---------- hold list ----------

export async function addHold(form: FormData) {
  const user = await requireUser(SENIOR);
  const name = text(form, "name", 80), idNumber = text(form, "id_number", 30).toUpperCase().replace(/\s+/g, "");
  const accountNo = text(form, "account_no", 20).replace(/\s+/g, ""), note = text(form, "note", 300);
  const rawPhone = text(form, "phone", 20);
  const phone = rawPhone ? mobile(rawPhone) : "";
  const source = form.get("source") === "police" ? "police" : "internal";
  const fir = text(form, "fir_number", 40), station = text(form, "police_station", 80);
  if (source === "police" && (fir.length < 2 || station.length < 2)) fail("/app/holds", "A police hold needs the FIR or notice number and the police station.");
  if (phone === null) fail("/app/holds", "Enter a 10-digit mobile number, or leave the phone blank.");
  if (!name && !phone && !idNumber && !accountNo) fail("/app/holds", "Enter at least one of name, phone, ID number or bank account.");
  if (/^[0-9]{12}$/.test(idNumber)) fail("/app/holds", "Do not store a full Aadhaar number. Use a PAN or another ID number.");
  if (accountNo && !/^[0-9]{9,18}$/.test(accountNo)) fail("/app/holds", "A bank account number is 9 to 18 digits.");
  if (note.length < 5) fail("/app/holds", "Say why this person is on hold and who asked for it.");
  const [{ id }] = await query<{ id: number }>(
    `insert into hold_list (name, phone, id_number, account_no, source, note, added_by, fir_number, police_station)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
    [name, phone, idNumber, accountNo, source, note, user.id, fir || null, station || null],
  );
  const hits = await ticketsMatchingHold(query, { phone: phone || undefined, idNumber, account: accountNo, name });
  await audit(user.id, "Hold list entry added", `${[name, phone, mask(idNumber), mask(accountNo)].filter(Boolean).join(", ")} (${source}${fir ? `, FIR ${fir}` : ""}). ${note}. Past matches: ${hits.map((h) => `${h.number} ${h.lot_status ?? h.status}`).join(", ") || "none"}.`);
  revalidatePath("/app/holds");
  redirect(`/app/holds?saved=1&added=${id}`);
}

export async function setHoldActive(form: FormData) {
  const user = await requireUser(SENIOR);
  const active = form.get("active") === "1";
  const [row] = await query<{ id: number; name: string; phone: string }>(
    "update hold_list set active = $1 where id = $2 returning id, name, phone", [active, Number(form.get("id"))]);
  if (row) await audit(user.id, active ? "Hold list entry switched on" : "Hold list entry switched off", `#${row.id} ${row.name} ${row.phone}`.trim());
  revalidatePath("/app/holds");
  redirect("/app/holds");
}

// ---------- scales and XRF machines (owner) ----------

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export async function addDevice(form: FormData) {
  const owner = await requireUser(["owner"]);
  const kind = form.get("kind") === "xrf" ? "xrf" : "scale";
  const label = text(form, "label", 60);
  if (label.length < 2) fail("/app/settings", "Give the device a name staff will recognise, for example Counter scale 1.");
  if (kind === "scale") {
    const cls = text(form, "accuracy_class", 2), cert = text(form, "certificate_no", 60);
    const on = text(form, "verified_on", 10), until = text(form, "valid_until", 10);
    const location = form.get("location") === "portable" ? "portable" : "shop";
    if (cls !== "I" && cls !== "II") fail("/app/settings", "Jewellery scales must be accuracy class I or II.");
    if (cert.length < 2) fail("/app/settings", "Enter the verification certificate number.");
    if (!isDate(on) || !isDate(until) || until < on) fail("/app/settings", "Enter the date the scale was verified and the date the certificate runs out.");
    const storeId = await writeStoreId(owner);
    await query(
      `insert into devices (kind, label, accuracy_class, certificate_no, verified_on, valid_until, location, added_by, store_id)
       values ('scale', $1, $2, $3, $4::date, $5::date, $6, $7, $8)`,
      [label, cls, cert, on, until, location, owner.id, storeId],
    );
    await audit(owner.id, "Scale added", `${label}, class ${cls}, certificate ${cert}, valid until ${until}, ${location}`);
  } else {
    const storeId = await writeStoreId(owner);
    await query("insert into devices (kind, label, added_by, store_id) values ('xrf', $1, $2, $3)", [label, owner.id, storeId]);
    await audit(owner.id, "XRF machine added", label);
  }
  revalidatePath("/app", "layout");
  redirect("/app/settings?saved=1");
}

export async function setDeviceActive(form: FormData) {
  const owner = await requireUser(["owner"]);
  const active = form.get("active") === "1";
  const [row] = await query<{ label: string }>("update devices set active = $1 where id = $2 returning label", [active, Number(form.get("id"))]);
  if (row) await audit(owner.id, active ? "Device switched on" : "Device switched off", row.label);
  revalidatePath("/app", "layout");
  redirect("/app/settings");
}

export async function recordXrfCheck(form: FormData) {
  const owner = await requireUser(["owner"]);
  const on = text(form, "check_on", 10), passed = form.get("result") === "pass";
  if (!isDate(on) || on > todayIST()) fail("/app/settings", "Enter the date of the calibration check.");
  const [row] = await query<{ label: string }>(
    "update devices set last_check_on = $1::date, check_passed = $2 where id = $3 and kind = 'xrf' returning label",
    [on, passed, Number(form.get("id"))],
  );
  if (row) await audit(owner.id, "XRF calibration check recorded", `${row.label}: ${passed ? "passed" : "failed"} on ${on}`);
  revalidatePath("/app", "layout");
  redirect("/app/settings?saved=1");
}

// ---------- custody ----------

export async function addCustody(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["melting", "signed", "declined"]);
  const type = text(form, "type", 12), bag = text(form, "bag_id", 40).toUpperCase(), note = text(form, "note", 200);
  if (!ticket.estimate_at) fail(path, "Custody is recorded for items that go for melting.");
  if (!(type in CUSTODY)) fail(path, "Choose what happened to the gold.");
  const paid = ticket.paid > 0;
  if (paid) {
    if (user.role !== "owner") fail(path, "This ticket has been paid, so the custody trail is locked. Only the owner can add a note.");
    if (type !== "note") fail(path, "After payment the custody trail cannot be changed. The owner can add a note, which is kept in the audit log.");
    if (note.length < 3) fail(path, "Write the note.");
  } else if (type === "note") {
    fail(path, "Owner notes are for after the ticket has been paid.");
  }
  if (type === "sealed" && bag.length < 3) fail(path, "Enter the number printed on the sealed bag.");
  if (type !== "sealed" && note.length < 3) fail(path, "Say who has the gold now, or where it is.");
  await tx(async (q) => {
    await q("insert into custody_events (ticket_id, type, bag_id, note, user_id) values ($1,$2,$3,$4,$5)", [
      ticket.id, type, type === "sealed" ? bag : null, note, user.id,
    ]);
    await logEvent(q, ticket.id, user.id, `Custody: ${CUSTODY[type as keyof typeof CUSTODY]}`, type === "sealed" ? `Bag ${bag}. ${note}`.trim() : note);
    if (type === "note") await audit(user.id, "Custody note after payment", `${ticket.number}: ${note}`, q);
  });
  revalidatePath(path);
  redirect(path);
}
