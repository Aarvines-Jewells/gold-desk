"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { SENIOR, requireUser } from "@/lib/auth";
import { exchangeBill, financialYear, gstOn, invoiceNumber, isGstin, RESOLUTIONS, STR_DECISIONS, COST_BEARERS } from "@/lib/books";
import { getDisputes, getLot, hasOpenDispute, ticketsForLot } from "@/lib/books-data";
import { getBrand, getItems, getKyc, type Brand } from "@/lib/data";
import { query, tx, type Query } from "@/lib/db";
import { kycMissing, phoneKey, todayIST } from "@/lib/rules";
import { audit, fail, logEvent, openTicket, rupees } from "@/lib/server";

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);
const num = (form: FormData, k: string) => (String(form.get(k) ?? "").trim() === "" ? NaN : Number(form.get(k)));
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const money = (n: number) => "Rs " + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------- Lots ----------

async function openLot(form: FormData, allowed: string[]) {
  const user = await requireUser(SENIOR);
  const id = Number(form.get("lot_id"));
  const lot = Number.isInteger(id) ? await getLot(id) : null;
  if (!lot) redirect("/app/lots");
  const path = `/app/lots/${lot.id}`;
  if (!allowed.includes(lot.status)) fail(path, "This lot has moved on. Check its current state below.");
  return { user, lot, path };
}

const pickedTickets = (form: FormData) => [...new Set(form.getAll("ticket").map(Number).filter((n) => Number.isInteger(n) && n > 0))];

/** Puts paid tickets into a lot. Every ticket must still be free: the table's key stops a second lot taking it. */
async function addToLot(q: Query, lotId: number, ids: number[], userId: number): Promise<string | null> {
  const free = new Map((await ticketsForLot(q)).map((t) => [t.id, t]));
  for (const id of ids) {
    const t = free.get(id);
    if (!t) return "One of those tickets is not paid in full or is already in a lot. Reload the page and choose again.";
    if (!(t.fine > 0)) return `Ticket ${t.number} has no gold weight recorded.`;
    const [lot] = await q<{ store_id: number | null }>("select store_id from lots where id = $1", [lotId]);
    if (lot?.store_id && t.store_id && lot.store_id !== t.store_id) return "A lot can only hold gold from one store.";
    if (!lot?.store_id && t.store_id) await q("update lots set store_id = $1 where id = $2", [t.store_id, lotId]);
    await q("insert into lot_tickets (ticket_id, lot_id, fine, payout, added_by) values ($1,$2,$3,$4,$5)", [t.id, lotId, t.fine.toFixed(3), t.total, userId]);
  }
  return null;
}

export async function createLot(form: FormData) {
  const user = await requireUser(SENIOR);
  const ids = pickedTickets(form);
  if (ids.length === 0) fail("/app/lots", "Tick at least one paid ticket to put in the lot.");
  const result = await tx(async (q) => {
    await q("select pg_advisory_xact_lock(771003)");
    const [{ id }] = await q<{ id: number }>("insert into lots (created_by) values ($1) returning id", [user.id]);
    const number = `LOT-${String(id).padStart(4, "0")}`;
    await q("update lots set number = $1 where id = $2", [number, id]);
    const error = await addToLot(q, id, ids, user.id);
    if (error) throw new LotError(error);
    await audit(user.id, "Lot created", `${number} with ${ids.length} ticket${ids.length === 1 ? "" : "s"}`, q);
    return id;
  }).catch((e) => (e instanceof LotError ? e.message : Promise.reject(e)));
  if (typeof result === "string") fail("/app/lots", result);
  revalidatePath("/app/lots");
  redirect(`/app/lots/${result}`);
}

class LotError extends Error {}

export async function addLotTickets(form: FormData) {
  const { user, lot, path } = await openLot(form, ["open"]);
  const ids = pickedTickets(form);
  if (ids.length === 0) fail(path, "Tick at least one ticket to add.");
  const error = await tx(async (q) => {
    await q("select pg_advisory_xact_lock(771003)");
    const e = await addToLot(q, lot.id, ids, user.id);
    if (e) throw new LotError(e);
    await audit(user.id, "Tickets added to lot", `${lot.number}: ${ids.length} added`, q);
    return null;
  }).catch((e) => (e instanceof LotError ? e.message : Promise.reject(e)));
  if (error) fail(path, error);
  revalidatePath(path);
  redirect(path);
}

export async function removeLotTicket(form: FormData) {
  const { user, lot, path } = await openLot(form, ["open"]);
  const ticketId = Number(form.get("ticket_id"));
  const gone = await query<{ ticket_id: number }>("delete from lot_tickets where lot_id = $1 and ticket_id = $2 returning ticket_id", [lot.id, ticketId]);
  if (gone.length > 0) await audit(user.id, "Ticket removed from lot", `${lot.number}: ticket id ${ticketId}`);
  revalidatePath(path);
  redirect(path);
}

export async function dispatchLot(form: FormData) {
  const { user, lot, path } = await openLot(form, ["open"]);
  const to = text(form, "dispatch_to", 80), gstin = text(form, "refiner_gstin", 15).toUpperCase(), date = text(form, "dispatch_date", 10);
  if (lot.tickets === 0) fail(path, "Add at least one ticket before sending the lot.");
  if (to.length < 3) fail(path, "Enter the name of the refiner or buyer.");
  if (gstin && !isGstin(gstin)) fail(path, "That GSTIN is not in the right format.");
  if (!isDate(date) || date > todayIST()) fail(path, "Enter the date the gold was handed over. It cannot be in the future.");
  await query("update lots set status = 'dispatched', dispatch_to = $1, refiner_gstin = $2, dispatch_date = $3 where id = $4", [to, gstin || null, date, lot.id]);
  await audit(user.id, "Lot dispatched", `${lot.number}: ${lot.fine.toFixed(3)} g pure gold to ${to} on ${date}`);
  revalidatePath("/app/lots", "layout");
  redirect(path);
}

/** Saves what the refiner credited and paid. Giving the payment date settles the lot for good. */
export async function settleLot(form: FormData) {
  const { user, lot, path } = await openLot(form, ["dispatched"]);
  const credited = num(form, "credited_fine"), sale = num(form, "sale_value"), gst = num(form, "gst_amount");
  const charges = num(form, "charges") || 0, other = num(form, "other_costs") || 0, paidOn = text(form, "payment_date", 10);
  if (!(credited > 0 && credited <= 100000)) fail(path, "Enter the pure gold the refiner credited, in grams.");
  if (!(sale > 0)) fail(path, "Enter the sale value before GST.");
  if (!(gst >= 0)) fail(path, "Enter the GST on the sale, or 0.");
  if (!(charges >= 0 && other >= 0)) fail(path, "Charges and costs cannot be negative.");
  if (paidOn && (!isDate(paidOn) || paidOn > todayIST() || paidOn < (lot.dispatch_date ?? ""))) fail(path, "The payment date must be between the dispatch date and today.");
  if (paidOn && form.get("confirm") !== "on") fail(path, "Tick the box to confirm the money has arrived. A settled lot cannot be changed.");
  await query(
    `update lots set credited_fine = $1, sale_value = $2, gst_amount = $3, charges = $4, other_costs = $5,
                     payment_date = $6, status = $7 where id = $8`,
    [credited.toFixed(3), sale.toFixed(2), gst.toFixed(2), charges.toFixed(2), other.toFixed(2), paidOn || null, paidOn ? "settled" : "dispatched", lot.id],
  );
  const gap = credited - lot.fine;
  await audit(user.id, paidOn ? "Lot settled" : "Refiner result saved",
    `${lot.number}: credited ${credited.toFixed(3)} g against ${lot.fine.toFixed(3)} g sent (${gap >= 0 ? "+" : ""}${gap.toFixed(3)} g), sale ${money(sale)}, costs ${money(charges + other)}${paidOn ? `, paid ${paidOn}` : ""}`);
  revalidatePath("/app", "layout");
  redirect(path);
}

// ---------- Invoices ----------

function mayInvoice(brand: Brand, path: string) {
  if (!brand.gstin) fail(path, "Add the business GSTIN in Settings before issuing an invoice.");
  if (!brand.gstConfirmed) fail(path, "GST invoices are switched off. The owner switches them on in Settings once the CA has confirmed the GST treatment.");
}

async function nextInvoiceNumber(q: Query, brand: Brand) {
  await q("select pg_advisory_xact_lock(771002)");
  const fy = financialYear(todayIST());
  const [{ n }] = await q<{ n: number }>(
    "select coalesce(max(split_part(number, '/', 3)::int), 0) + 1 as n from invoices where number like $1", [`${brand.invoicePrefix}/${fy}/%`]);
  return invoiceNumber(brand.invoicePrefix, fy, n);
}

const sellerOf = (b: Brand) => JSON.stringify({ name: b.brandName, legalName: b.legalName, address: b.address, phone: b.phone, gstin: b.gstin, pan: b.pan });

export async function issueBullionInvoice(form: FormData) {
  const { user, lot, path } = await openLot(form, ["dispatched", "settled"]);
  const brand = await getBrand();
  mayInvoice(brand, path);
  const buyer = text(form, "buyer_name", 80), gstin = text(form, "buyer_gstin", 15).toUpperCase(), address = text(form, "buyer_address", 200);
  const description = text(form, "description", 120), weight = num(form, "weight"), taxable = num(form, "taxable");
  if (buyer.length < 3) fail(path, "Enter the buyer's name.");
  if (!isGstin(gstin)) fail(path, "Enter the buyer's GSTIN. A sale of melted gold to a refiner is a business sale.");
  if (address.length < 10) fail(path, "Enter the buyer's address.");
  if (description.length < 3) fail(path, "Describe what is sold.");
  if (!(weight > 0)) fail(path, "Enter the weight sold, in grams.");
  if (!(taxable > 0)) fail(path, "Enter the sale value before GST.");
  const tax = gstOn(taxable, brand.gstRate, brand.gstin, gstin);
  const number = await tx(async (q) => {
    const [dup] = await q("select 1 from invoices where lot_id = $1 and status = 'issued'", [lot.id]);
    if (dup) return null;
    const n = await nextInvoiceNumber(q, brand);
    await q(
      `insert into invoices (number, type, lot_id, buyer_name, buyer_gstin, buyer_address, description, hsn, weight, gst_rate,
                             taxable, cgst, sgst, igst, total, payable, seller, created_by, store_id)
       values ($1,'bullion_sale',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14,$15::text::jsonb,$16,$17)`,
      [n, lot.id, buyer, gstin, address, description, brand.hsnBullion, weight.toFixed(3), brand.gstRate, tax.taxable, tax.cgst, tax.sgst, tax.igst,
       tax.total, sellerOf(brand), user.id, lot.store_id],
    );
    // Saves typing the same figures again when the refiner's result is recorded.
    if (lot.status === "dispatched" && lot.sale_value === null)
      await q("update lots set sale_value = $1, gst_amount = $2 where id = $3", [tax.taxable, tax.gst, lot.id]);
    await audit(user.id, "Invoice issued", `${n}: bullion sale of ${lot.number} to ${buyer}, ${money(tax.taxable)} + GST ${money(tax.gst)}`, q);
    return n;
  });
  if (!number) fail(path, "This lot already has an invoice. Cancel it first to issue another.");
  revalidatePath("/app", "layout");
  redirect(path);
}

export async function issueExchangeInvoice(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["signed"], SENIOR);
  const [brand, kyc] = await Promise.all([getBrand(), getKyc(ticket.id)]);
  mayInvoice(brand, path);
  if (!kyc || kycMissing(kyc).length > 0) fail(path, "Complete the customer's KYC first.");
  const description = text(form, "description", 120), weight = num(form, "weight"), value = num(form, "value");
  if (description.length < 3) fail(path, "Describe the new piece the customer is taking.");
  if (!(value > 0)) fail(path, "Enter the value of the new piece before GST.");
  if (!Number.isNaN(weight) && !(weight > 0)) fail(path, "The weight must be above zero, or left blank.");
  const tax = gstOn(value, brand.gstRate, brand.gstin, "");
  const error = await tx(async (q): Promise<string | null> => {
    await q("select id from tickets where id = $1 for update", [ticket.id]);
    if (await hasOpenDispute(ticket.id, q)) return "A dispute is open on this ticket. Resolve it first.";
    const [{ paid }] = await q<{ paid: number }>(
      "select coalesce(sum(amount), 0)::int as paid from payments where ticket_id = $1 and reversed_at is null", [ticket.id]);
    const owed = (ticket.total ?? 0) - paid;
    if (owed <= 0) return "This ticket is already paid in full, so there is no old gold value left to set against new jewellery.";
    const { credit, payable } = exchangeBill(tax, owed);
    const n = await nextInvoiceNumber(q, brand);
    const [{ id: paymentId }] = await q<{ id: number }>(
      `insert into payments (ticket_id, mode, amount, utr, name_matched, phone_key, id_key, paid_by, store_id)
       values ($1,'exchange',$2,$3,true,$4,$5,$6,$7) returning id`,
      [ticket.id, credit, n, phoneKey(ticket.phone), kyc!.id_number, user.id, ticket.store_id],
    );
    await q(
      `insert into invoices (number, type, ticket_id, buyer_name, buyer_address, description, hsn, weight, gst_rate,
                             taxable, cgst, sgst, igst, total, old_gold_credit, payable, payment_id, seller, created_by, store_id)
       values ($1,'exchange',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::text::jsonb,$18,$19)`,
      [n, ticket.id, kyc!.legal_name, kyc!.address, description, brand.hsnJewellery, Number.isNaN(weight) ? null : weight.toFixed(3), brand.gstRate,
       tax.taxable, tax.cgst, tax.sgst, tax.igst, tax.total, credit, payable, paymentId, sellerOf(brand), user.id, ticket.store_id],
    );
    await logEvent(q, ticket.id, user.id, "Exchange invoice issued",
      `${n}: new piece ${money(tax.taxable)} + GST ${money(tax.gst)} = ${money(tax.total)}, old gold ${rupees(credit)} taken off, customer pays ${money(payable)}`);
    if (credit === owed) await logEvent(q, ticket.id, user.id, "Paid in full", rupees(ticket.total ?? 0));
    await audit(user.id, "Invoice issued", `${n}: exchange on ${ticket.number}, ${money(tax.total)} less old gold ${rupees(credit)}`, q);
    return null;
  });
  if (error) fail(path, error);
  revalidatePath("/app", "layout");
  redirect(path);
}

export async function cancelInvoice(form: FormData) {
  const owner = await requireUser(["owner"]);
  const id = Number(form.get("invoice_id")), reason = text(form, "reason", 300), back = text(form, "back", 60) || "/app/invoices";
  const path = /^\/app\/(invoices|lots\/\d+|tickets\/\d+)$/.test(back) ? back : "/app/invoices";
  if (reason.length < 5) fail(path, "Give the reason for cancelling the invoice.");
  const done = await tx(async (q) => {
    const [inv] = await q<{ id: number; number: string; ticket_id: number | null; payment_id: number | null; status: string }>(
      "select id, number, ticket_id, payment_id, status from invoices where id = $1 for update", [id]);
    if (!inv || inv.status !== "issued") return false;
    await q("update invoices set status = 'cancelled', cancel_reason = $1, cancelled_by = $2, cancelled_at = now() where id = $3", [reason, owner.id, id]);
    if (inv.payment_id) {
      // The old gold value goes back to being owed to the customer.
      await q("update payments set reversed_at = now(), reversed_by = $1, reverse_reason = $2 where id = $3 and reversed_at is null",
        [owner.id, `Invoice ${inv.number} cancelled: ${reason}`.slice(0, 300), inv.payment_id]);
    }
    if (inv.ticket_id) await logEvent(q, inv.ticket_id, owner.id, "Exchange invoice cancelled", `${inv.number}. ${reason}`);
    await audit(owner.id, "Invoice cancelled", `${inv.number}. ${reason}`, q);
    return true;
  });
  if (!done) fail(path, "That invoice is already cancelled.");
  revalidatePath("/app", "layout");
  redirect(path);
}

// ---------- Disputes ----------

export async function openDispute(form: FormData) {
  const { user, ticket, path } = await openTicket(form, ["melting", "signed"], SENIOR);
  const reason = text(form, "reason", 300), sample = text(form, "sample_id", 40).toUpperCase(), until = text(form, "sample_until", 10);
  if (!ticket.estimate_at) fail(path, "Disputes are recorded for gold that was melted.");
  if (ticket.status === "melting" && !(await getItems(ticket.id)).some((it) => it.stage === "melt")) fail(path, "Record the melt result first.");
  if (ticket.status === "signed" && ticket.paid >= (ticket.total ?? 0)) fail(path, "This ticket is already paid in full.");
  if (reason.length < 5) fail(path, "Say what the customer disputes.");
  if (sample.length < 3) fail(path, "Enter the number of the sealed sample kept from the melt.");
  if (!isDate(until) || until < todayIST()) fail(path, "Enter the date the sample is kept until. It cannot be in the past.");
  if (await hasOpenDispute(ticket.id)) fail(path, "A dispute is already open on this ticket.");
  await tx(async (q) => {
    await q("insert into disputes (ticket_id, type, reason, sample_id, sample_until, opened_by) values ($1,'disputed_result',$2,$3,$4,$5)",
      [ticket.id, reason, sample, until, user.id]);
    await logEvent(q, ticket.id, user.id, "Dispute opened", `${reason} Sample ${sample}, kept until ${until}. Payout on hold.`);
  });
  revalidatePath("/app", "layout");
  redirect(path);
}

async function openDisputeOf(form: FormData, roles = SENIOR) {
  const { user, ticket, path } = await openTicket(form, ["melting", "signed"], roles);
  const dispute = (await getDisputes(ticket.id)).find((d) => d.resolution === null);
  if (!dispute) fail(path, "There is no open dispute on this ticket.");
  return { user, ticket, path, dispute: dispute! };
}

export async function saveReassay(form: FormData) {
  const { user, ticket, path, dispute } = await openDisputeOf(form);
  const centre = text(form, "reassay_centre", 100), on = text(form, "reassay_requested_on", 10), purity = num(form, "reassay_purity"), bearer = text(form, "cost_bearer", 10);
  if (centre.length < 3) fail(path, "Enter the assay centre the customer chose.");
  if (!isDate(on) || on > todayIST()) fail(path, "Enter the date the re-assay was asked for.");
  if (!(bearer in COST_BEARERS)) fail(path, "Choose who pays for the re-assay.");
  if (!Number.isNaN(purity) && !(purity > 0 && purity <= 100)) fail(path, "The re-assay purity is a percentage between 0 and 100.");
  await tx(async (q) => {
    await q("update disputes set reassay_centre = $1, reassay_requested_on = $2, reassay_purity = $3, cost_bearer = $4 where id = $5",
      [centre, on, Number.isNaN(purity) ? null : purity.toFixed(2), bearer, dispute.id]);
    await logEvent(q, ticket.id, user.id, "Re-assay recorded",
      `${centre}, asked for on ${on}, paid by ${COST_BEARERS[bearer as keyof typeof COST_BEARERS].toLowerCase()}${Number.isNaN(purity) ? "" : `. Result ${purity.toFixed(2)}%`}`);
  });
  revalidatePath(path);
  redirect(path);
}

export async function resolveDispute(form: FormData) {
  const { user, ticket, path, dispute } = await openDisputeOf(form);
  const resolution = text(form, "resolution", 14), note = text(form, "resolution_note", 300);
  if (resolution !== "upheld" && resolution !== "renegotiated") fail(path, "Choose how the dispute ended.");
  if (resolution === "renegotiated" && user.role !== "owner") fail(path, "Only the owner can agree new figures.");
  if (resolution === "renegotiated" && ticket.status !== "melting") fail(path, "The customer has already signed the final payout, so the figures cannot change.");
  if (note.length < 5) fail(path, "Write what was decided and why.");
  await tx(async (q) => {
    await q("update disputes set resolution = $1, resolution_note = $2, resolved_by = $3, resolved_at = now() where id = $4", [resolution, note, user.id, dispute.id]);
    await logEvent(q, ticket.id, user.id, `Dispute closed: ${RESOLUTIONS[resolution as "upheld" | "renegotiated"].toLowerCase()}`, note);
  });
  revalidatePath("/app", "layout");
  redirect(path);
}

// ---------- Suspicious transaction log ----------

export async function addStr(form: FormData) {
  const owner = await requireUser(["owner"]);
  const number = text(form, "ticket_number", 20).toUpperCase(), note = text(form, "note", 500), decision = text(form, "decision", 10);
  if (note.length < 10) fail("/app/holds", "Describe what looked suspicious and what you did about it.");
  if (!(decision in STR_DECISIONS)) fail("/app/holds", "Choose the decision.");
  await query("insert into str_log (ticket_number, note, decision, user_id) values ($1,$2,$3,$4)", [number || null, note, decision, owner.id]);
  await audit(owner.id, "Suspicious transaction log entry added", number || "no ticket");
  revalidatePath("/app/holds");
  redirect("/app/holds?saved=1");
}
