"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { SENIOR, requireUser } from "@/lib/auth";
import {
  GOLD_SOURCES, addDays, complianceProblem, type ComplianceSettings, DEFAULT_COMPLIANCE,
} from "@/lib/compliance-rules";
import { getCompliance, getItems, getTicket } from "@/lib/data";
import { query, tx, type Query } from "@/lib/db";
import { seizureLines, seizureRecoveryLines, seizureReturnLines } from "@/lib/ledger";
import { postJournal } from "@/lib/postings";
import { todayIST } from "@/lib/rules";
import { getStore } from "@/lib/scope";
import { audit, fail, logEvent } from "@/lib/server";

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);

function jpegBody(form: FormData, key: string): string | null {
  const v = String(form.get(key) ?? "");
  const prefix = "data:image/jpeg;base64,";
  if (!v.startsWith(prefix) || v.length > 8_000_000) return null;
  const b64 = v.slice(prefix.length);
  const head = Buffer.from(b64.slice(0, 8), "base64");
  if (head[0] !== 0xff || head[1] !== 0xd8) return null;
  return b64;
}

async function storeLoose(q: Query, kind: "notice" | "seizure_memo", b64: string, userId: number): Promise<number> {
  const { createHash } = await import("node:crypto");
  const sha = createHash("sha256").update(Buffer.from(b64, "base64")).digest("hex");
  const [{ id }] = await q<{ id: number }>(
    `insert into files (ticket_id, kind, mime, data, size, sha256, retain_until, uploaded_by)
     values (null, $1, 'image/jpeg', decode($2, 'base64'), $3, $4, (now() + interval '8 years')::date, $5) returning id`,
    [kind, b64, Buffer.from(b64, "base64").length, sha, userId],
  );
  return id;
}

export async function saveCompliance(form: FormData) {
  const owner = await requireUser(["owner"]);
  const next: ComplianceSettings = {
    ...DEFAULT_COMPLIANCE,
    holdDays: Number(form.get("holdDays")),
    holdAll: form.get("holdAll") === "on",
    sales30: Number(form.get("sales30")),
    sales90: Number(form.get("sales90")),
    cashDays7: Number(form.get("cashDays7")),
    nearCapPct: Number(form.get("nearCapPct")),
    nearCapTimes: Number(form.get("nearCapTimes")),
    smallPieces: Number(form.get("smallPieces")),
    smallGrams: Number(form.get("smallGrams")),
    booksYears: Number(form.get("booksYears")),
    pmlaYears: Number(form.get("pmlaYears")),
    pmlaWarn: Number(form.get("pmlaWarn")),
    pmlaAlert: Number(form.get("pmlaAlert")),
  };
  const problem = complianceProblem(next);
  if (problem) fail("/app/settings", problem);
  await query(
    `insert into settings (key, value) values ('compliance', $1::text::jsonb)
     on conflict (key) do update set value = excluded.value`,
    [JSON.stringify(next)],
  );
  await audit(owner.id, "Compliance settings saved", `Flagged tickets wait ${next.holdDays} days. Hold every ticket: ${next.holdAll ? "on" : "off"}. Repeat at ${next.sales30} sales in 30 days. Books ${next.booksYears} years, PMLA-style records ${next.pmlaYears} years.`);
  revalidatePath("/app/settings");
  redirect("/app/settings?saved=1");
}

export async function saveSource(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("ticket_id"));
  const ticket = await getTicket(user, id);
  if (!ticket || !["draft", "melting"].includes(ticket.status)) fail("/app", "That ticket cannot be changed.");
  const source = text(form, "gold_source", 20);
  const note = text(form, "gold_source_note", 200);
  if (!(source in GOLD_SOURCES)) fail(`/app/tickets/${id}`, "Choose where the gold came from.");
  if (source === "other" && note.length < 3) fail(`/app/tickets/${id}`, "Say where the gold came from.");
  await query("update tickets set gold_source = $1, gold_source_note = $2 where id = $3", [source, note, id]);
  await logEvent(query, id, user.id, "Source of gold recorded", GOLD_SOURCES[source as keyof typeof GOLD_SOURCES] + (note ? `. ${note}` : ""));
  revalidatePath(`/app/tickets/${id}`);
  redirect(`/app/tickets/${id}`);
}

export async function saveCctv(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("ticket_id"));
  const ticket = await getTicket(user, id);
  if (!ticket) {
    fail("/app", "That ticket cannot be changed.");
    return;
  }
  if (ticket.status === "void" || ticket.status === "declined") fail("/app", "That ticket cannot be changed.");
  const camera = text(form, "cctv_camera", 40);
  if (camera.length < 2) fail(`/app/tickets/${id}`, "Name the camera or the counter.");
  await query(
    `update tickets set cctv_camera = $1, cctv_at = coalesce(cctv_at, now()),
            cctv_nvr = coalesce(nullif($3,''), cctv_nvr), cctv_clip = coalesce(nullif($4,''), cctv_clip)
      where id = $2`,
    [camera, id, String(form.get("cctv_nvr") ?? "").trim().slice(0, 40), String(form.get("cctv_clip") ?? "").trim().slice(0, 80)],
  );
  await logEvent(query, id, user.id, "CCTV reference saved", camera);
  redirect(`/app/tickets/${id}`);
}

export async function overrideHold(form: FormData) {
  const owner = await requireUser(["owner"]);
  const id = Number(form.get("ticket_id"));
  const reason = text(form, "reason", 300);
  if (reason.length < 5) fail(`/app/tickets/${id}`, "Write why the holding period is being shortened.");
  const ticket = await getTicket(owner, id);
  if (!ticket) fail("/app", "Ticket not found.");
  const today = todayIST();
  await query(
    `update tickets set melt_hold_until = now(), lot_hold_until = $2::date, hold_override_by = $3, hold_override_reason = $4 where id = $1`,
    [id, today, owner.id, reason],
  );
  await audit(owner.id, "Holding period overridden", `${ticket!.number}: ${reason}`);
  if (ticket!.status !== "signed") await logEvent(query, id, owner.id, "Holding period overridden", reason);
  redirect(`/app/tickets/${id}`);
}

export async function reviewVelocity(form: FormData) {
  const user = await requireUser(SENIOR);
  const id = Number(form.get("ticket_id"));
  const note = text(form, "velocity_review_note", 300);
  if (note.length < 5) fail(`/app/tickets/${id}`, "Write what you checked before allowing this seller to sign.");
  await query("update tickets set velocity_reviewed_by = $1, velocity_review_note = $2 where id = $3 and status in ('draft','melting')", [user.id, note, id]);
  await logEvent(query, id, user.id, "Repeat-seller review", note);
  await audit(user.id, "Repeat-seller review", `Ticket ${id}: ${note}`);
  redirect(`/app/tickets/${id}`);
}

export async function markLeft(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("ticket_id"));
  const reason = text(form, "reason", 200);
  if (reason.length < 3) fail(`/app/tickets/${id}`, "Say why the seller left.");
  const ticket = await getTicket(user, id);
  if (!ticket || !["draft", "melting"].includes(ticket.status)) fail(`/app/tickets/${id}`, "This ticket is already closed.");
  await query("update tickets set left_at = now(), left_reason = $2 where id = $1", [id, reason]);
  await logEvent(query, id, user.id, "Seller left", reason);
  redirect(`/app/tickets/${id}`);
}

export async function openEnquiry(form: FormData) {
  const user = await requireUser(SENIOR);
  const station = text(form, "station", 80), officer = text(form, "officer_name", 80), rank = text(form, "officer_rank", 40);
  const fir = text(form, "fir_number", 40), notice = text(form, "notice_type", 8);
  const asked = text(form, "asked_on", 10), items = text(form, "items_asked", 500);
  if (station.length < 2 || officer.length < 2 || rank.length < 2 || fir.length < 2) fail("/app/police", "Enter the station, the officer, their rank and the FIR or notice number.");
  if (!["s94", "s106", "other"].includes(notice)) fail("/app/police", "Choose the kind of notice.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asked)) fail("/app/police", "Enter the date of the request.");
  const shot = jpegBody(form, "notice");
  const fileId = shot ? await storeLoose(query, "notice", shot, user.id) : null;
  const [{ id }] = await query<{ id: number }>(
    `insert into police_enquiries (asked_on, station, officer_name, officer_rank, fir_number, notice_type, notice_file, items_asked, note, opened_by)
     values ($1::date,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
    [asked, station, officer, rank, fir, notice, fileId, items, text(form, "note", 500), user.id],
  );
  await audit(user.id, "Police enquiry opened", `${station}, ${rank} ${officer}, ${fir}, notice ${notice}.`);
  redirect(`/app/police/${id}`);
}

export async function linkEnquiryTicket(form: FormData) {
  const user = await requireUser(SENIOR);
  const enquiry = Number(form.get("enquiry_id")), ticketId = Number(form.get("ticket_id"));
  const ticket = await getTicket(user, ticketId);
  if (!ticket) {
    fail(`/app/police/${enquiry}`, "No ticket with that id.");
    return;
  }
  await query("insert into police_enquiry_tickets (enquiry_id, ticket_id) values ($1,$2) on conflict do nothing", [enquiry, ticketId]);
  await query("update tickets set legal_hold = true where id = $1", [ticketId]);
  await audit(user.id, "Ticket placed on legal hold", `${ticket.number} linked to police enquiry ${enquiry}.`);
  redirect(`/app/police/${enquiry}`);
}

export async function setEnquiryStatus(form: FormData) {
  const user = await requireUser(SENIOR);
  const id = Number(form.get("enquiry_id"));
  const status = text(form, "status", 20);
  if (!["open", "documents_given", "seized", "closed", "returned"].includes(status)) fail(`/app/police/${id}`, "Choose a status.");
  await query("update police_enquiries set status = $1 where id = $2", [status, id]);
  await audit(user.id, "Police enquiry updated", `Enquiry ${id} is now ${status}.`);
  redirect(`/app/police/${id}`);
}

export async function recordSeizure(form: FormData) {
  const user = await requireUser(SENIOR);
  const enquiry = Number(form.get("enquiry_id"));
  const ticketId = Number(form.get("ticket_id"));
  const memo = text(form, "memo_number", 40);
  const treatment = form.get("treatment") === "receivable" ? "receivable" : "loss";
  const path = `/app/police/${enquiry}`;
  if (memo.length < 2) fail(path, "Enter the seizure memo number.");
  const ticket = await getTicket(user, ticketId);
  if (!ticket) {
    fail(path, "Only a signed purchase can be seized in the books.");
    return;
  }
  if (ticket.status !== "signed") fail(path, "Only a signed purchase can be seized in the books.");
  if (ticket.seized_at) fail(path, "This ticket is already marked seized.");
  const [lot] = await query<{ status: string }>(
    "select l.status from lot_tickets lt join lots l on l.id = lt.lot_id where lt.ticket_id = $1",
    [ticketId],
  );
  const stage = lot?.status === "dispatched" || lot?.status === "settled" ? "transit" : ticket.estimate_at ? "melted" : "unmelted";
  const cost = ticket.total ?? 0;
  if (!(cost > 0)) fail(path, "This ticket has no payout to write off.");
  const store = ticket.store_id ? await getStore(ticket.store_id) : null;
  const items = await getItems(ticketId);
  const weight = items.reduce((s, it) => s + it.net_weight, 0);
  await tx(async (q) => {
    const shot = jpegBody(form, "memo");
    const memoFile = shot ? await storeLoose(q, "seizure_memo", shot, user.id) : null;
    const [{ id }] = await q<{ id: number }>(
      `insert into seizures (enquiry_id, ticket_id, memo_number, memo_file, weight, cost, stage, treatment, note, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
      [enquiry, ticketId, memo, memoFile, weight.toFixed(3), cost, stage, treatment, text(form, "note", 300), user.id],
    );
    await q("update tickets set seized_at = now(), legal_hold = true where id = $1", [ticketId]);
    await q("update police_enquiries set status = 'seized' where id = $1", [enquiry]);
    if (lot?.status === "open") await q("delete from lot_tickets where ticket_id = $1", [ticketId]);
    await postJournal(q, {
      storeId: ticket.store_id, date: todayIST(), source: "seizure", sourceId: String(id),
      memo: `Seizure ${memo} on ${ticket.number}`, userId: user.id, refTicket: ticketId,
      lines: seizureLines(ticket.store_id ?? 1, store?.name ?? "", cost, stage, treatment),
    });
    await audit(user.id, "Gold seized", `${ticket.number}, memo ${memo}, ${treatment}, Rs ${cost}.`, q);
  });
  redirect(path);
}

export async function recoverSeizure(form: FormData) {
  const user = await requireUser(SENIOR);
  const id = Number(form.get("seizure_id"));
  const amount = Number(text(form, "amount", 12));
  const [row] = await query<{ id: number; enquiry_id: number; ticket_id: number; cost: number; recovered: number; treatment: "loss" | "receivable"; store_id: number | null; number: string }>(
    `select s.id, s.enquiry_id, s.ticket_id, s.cost, s.recovered::float8 as recovered, s.treatment, t.store_id, t.number
       from seizures s join tickets t on t.id = s.ticket_id where s.id = $1 and s.returned_at is null`,
    [id],
  );
  const path = `/app/police/${row?.enquiry_id ?? ""}`;
  if (!row || row.treatment !== "receivable") fail(path || "/app/police", "Recovery is recorded only when the seizure was booked as money due from the seller.");
  if (!(amount > 0) || amount > row.cost - Number(row.recovered)) fail(path, "Enter an amount that is still outstanding.");
  const store = row.store_id ? await getStore(row.store_id) : null;
  const [bank] = await query<{ id: number }>("select id from bank_accounts where active order by id limit 1");
  await tx(async (q) => {
    await q("update seizures set recovered = recovered + $2 where id = $1", [id, amount.toFixed(2)]);
    await postJournal(q, {
      storeId: row.store_id, date: todayIST(), source: "seizure-recovery", sourceId: `${id}-${Date.now()}`,
      memo: `Recovery on ${row.number}`, userId: user.id, refTicket: row.ticket_id,
      lines: seizureRecoveryLines(row.store_id ?? 1, store?.name ?? "", amount, `bank:${bank?.id ?? 1}`),
    });
    await audit(user.id, "Seizure recovery", `${row.number}: Rs ${amount}.`, q);
  });
  redirect(path);
}

export async function returnSeizure(form: FormData) {
  const user = await requireUser(["owner"]);
  const id = Number(form.get("seizure_id"));
  const [row] = await query<{ id: number; enquiry_id: number; ticket_id: number; cost: number; stage: "melted" | "unmelted" | "transit"; treatment: "loss" | "receivable"; store_id: number | null; number: string; returned_at: Date | null }>(
    `select s.id, s.enquiry_id, s.ticket_id, s.cost, s.stage, s.treatment, t.store_id, t.number, s.returned_at
       from seizures s join tickets t on t.id = s.ticket_id where s.id = $1`,
    [id],
  );
  if (!row || row.returned_at) fail("/app/police", "That seizure cannot be reversed.");
  const store = row.store_id ? await getStore(row.store_id) : null;
  await tx(async (q) => {
    await q("update seizures set returned_at = now() where id = $1", [id]);
    await q("update tickets set seized_at = null where id = $1", [row.ticket_id]);
    await q("update police_enquiries set status = 'returned' where id = $1", [row.enquiry_id]);
    await postJournal(q, {
      storeId: row.store_id, date: todayIST(), source: "seizure-return", sourceId: String(id),
      memo: `Seized gold returned: ${row.number}`, userId: user.id, refTicket: row.ticket_id,
      lines: seizureReturnLines(row.store_id ?? 1, store?.name ?? "", row.cost, row.stage, row.treatment),
    });
    await audit(user.id, "Seized gold returned", row.number, q);
  });
  redirect(`/app/police/${row.enquiry_id}`);
}

export async function saveStr(form: FormData) {
  const owner = await requireUser(["owner"]);
  const subject = text(form, "subject", 120), grounds = text(form, "grounds", 1000);
  const on = text(form, "suspicion_on", 10);
  const ids = text(form, "tickets", 200);
  if (subject.length < 3 || grounds.length < 5 || !/^\d{4}-\d{2}-\d{2}$/.test(on)) fail("/app/str", "Enter the subject, why it is suspicious, and the date you formed the suspicion.");
  const due = addDays(on, 7);
  await query(
    `insert into str_cases (subject, grounds, flags, amount, kind, suspicion_on, due_on, linked_tickets, created_by)
     values ($1,$2,$3,$4,$5,$6::date,$7::date,$8::text::jsonb,$9)`,
    [subject, grounds, text(form, "flags", 300), Number(form.get("amount")) || null, form.get("kind") === "attempted" ? "attempted" : "executed", on, due, JSON.stringify(ids.split(/[,\s]+/).filter(Boolean)), owner.id],
  );
  await audit(owner.id, "STR draft saved", `${subject}. Due ${due}. Not shown to counter staff.`);
  redirect("/app/str?saved=1");
}

export async function purgeExpired(form: FormData) {
  const owner = await requireUser(["owner"]);
  if (form.get("confirm") !== "PURGE") fail("/app/settings", "Type PURGE to anonymise records that are past the retention period.");
  const policy = await getCompliance();
  const books = policy.booksYears || 8;
  const [{ n }] = await query<{ n: number }>(
    `with old as (
       select id from tickets
        where coalesce(legal_hold, false) = false and seized_at is null
          and coalesce(signed_at, created_at) < now() - make_interval(years => $1)
     )
     update tickets t set customer_name = 'Anonymised', phone = '0000000000', address = null, signature = null, estimate_signature = null
       from old where t.id = old.id
     returning t.id`,
    [books],
  );
  await audit(owner.id, "Retention purge", `${n ?? 0} tickets older than ${books} years anonymised. Legal holds and seizures were left. Aadhaar was already stored as last 4 digits only.`);
  redirect("/app/settings?saved=1");
}
