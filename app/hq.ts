"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { APPROVERS, SENIOR, TREASURY_DESK, requireUser } from "@/lib/auth";
import { checkerProblem } from "@/lib/rbac";
import { limitFor, queueApproval } from "@/lib/approvals-data";
import { query, tx } from "@/lib/db";
import { nextNumber, postTopupDisbursement, postTransferDispatch, postTransferReceipt } from "@/lib/treasury";
import { insuranceAlert, receiveVariance, transferValue } from "@/lib/treasury-rules";
import { generateTotpSecret, verifyTotp } from "@/lib/totp";
import { pending2faUser, roleHome, startSession, storeAccessProblem } from "@/lib/auth";
import { syncBullion, pushHqRateToBranches } from "@/lib/bullion";
import { refreshAlerts } from "@/lib/alerts";
import { audit, fail } from "@/lib/server";
import { todayIST, mobile } from "@/lib/rules";
import { viewStoreId, writeStoreId } from "@/lib/scope";
import { referralCommission, routePincode } from "@/lib/ops-rules";

const text = (form: FormData, k: string, max: number) => String(form.get(k) ?? "").trim().slice(0, max);

export async function verifyLogin2fa(form: FormData) {
  const uid = await pending2faUser();
  if (!uid) fail("/login", "Sign in again.");
  const code = text(form, "code", 8);
  const [user] = await query<{ totp_secret: string | null; totp_enabled: boolean; store_id: number | null; role: import("@/lib/rbac").Role }>(
    "select totp_secret, totp_enabled, store_id, role from users where id = $1 and active", [uid],
  );
  if (!user?.totp_secret || !verifyTotp(user.totp_secret, code)) fail("/login/2fa", "That code is not valid.");
  const lat = Number(form.get("lat")), lng = Number(form.get("lng"));
  const problem = await storeAccessProblem(user.store_id, Number.isFinite(lat) ? lat : null, Number.isFinite(lng) ? lng : null);
  if (problem) fail("/login", problem);
  await startSession(uid!);
  redirect(roleHome(user.role));
}

export async function beginTotp() {
  const user = await requireUser();
  const secret = generateTotpSecret();
  await query("update users set totp_secret = $1, totp_enabled = false where id = $2", [secret, user.id]);
  redirect("/app/security?enroll=1");
}

export async function confirmTotp(form: FormData) {
  const user = await requireUser();
  const [row] = await query<{ totp_secret: string | null }>("select totp_secret from users where id = $1", [user.id]);
  if (!row?.totp_secret || !verifyTotp(row.totp_secret, text(form, "code", 8))) fail("/app/security", "That code is not valid.");
  await query("update users set totp_enabled = true, totp_confirmed_at = now() where id = $1", [user.id]);
  await audit(user.id, "2FA enabled", user.email);
  redirect("/app/security?saved=1");
}

export async function revokeSession(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("id"));
  await query(
    "update sessions set revoked_at = now(), revoked_by = $1 where id = $2 and (user_id = $1 or $3)",
    [user.id, id, user.role === "owner"],
  );
  await audit(user.id, "Session revoked", String(id));
  redirect("/app/security?saved=1");
}

export async function saveStoreSecurity(form: FormData) {
  const user = await requireUser(["owner"]);
  const id = Number(form.get("store_id"));
  await query(
    `update stores set ip_allowlist = $1, geofence_lat = $2, geofence_lng = $3, geofence_m = $4,
            cash_min = $5, cash_max = $6, insurance_cap = $7, google_review_url = $8,
            franchise = $9, royalty_bps = $10, hq_rate_guard_bps = $11, legal_name = coalesce(nullif($12,''), legal_name),
            is_hub = $13
      where id = $14`,
    [
      text(form, "ip_allowlist", 300),
      text(form, "geofence_lat", 20) ? Number(form.get("geofence_lat")) : null,
      text(form, "geofence_lng", 20) ? Number(form.get("geofence_lng")) : null,
      Number(form.get("geofence_m") || 0),
      Number(form.get("cash_min") || 0), Number(form.get("cash_max") || 0), Number(form.get("insurance_cap") || 0),
      text(form, "google_review_url", 200), form.get("franchise") === "on",
      Number(form.get("royalty_bps") || 0), Number(form.get("hq_rate_guard_bps") || 0),
      text(form, "legal_name", 120), form.get("is_hub") === "on", id,
    ],
  );
  await audit(user.id, "Store security saved", String(id));
  redirect("/app/stores?saved=1");
}

export async function mapUserStores(form: FormData) {
  const owner = await requireUser(["owner"]);
  const userId = Number(form.get("user_id"));
  const ids = form.getAll("store_id").map(Number).filter((n) => Number.isInteger(n) && n > 0);
  await tx(async (q) => {
    await q("delete from user_stores where user_id = $1", [userId]);
    for (const sid of ids) await q("insert into user_stores (user_id, store_id) values ($1,$2) on conflict do nothing", [userId, sid]);
    if (ids[0]) await q("update users set store_id = $1 where id = $2", [ids[0], userId]);
  });
  await audit(owner.id, "Store access mapped", `user ${userId}: ${ids.join(",")}`);
  redirect("/app/settings?saved=1");
}

export async function saveApprovalLimit(form: FormData) {
  const owner = await requireUser(["owner"]);
  const role = text(form, "role", 20);
  const kind = text(form, "kind", 12) as "payout" | "topup" | "transfer";
  const max = Number(form.get("max_amount"));
  const storeId = Number(form.get("store_id")) || null;
  if (!Number.isInteger(max) || max < 0) fail("/app/approvals", "Enter a rupee limit.");
  await query("delete from approval_limits where role = $1 and kind = $2 and store_id is not distinct from $3", [role, kind, storeId]);
  await query(
    `insert into approval_limits (role, store_id, kind, max_amount) values ($1,$2,$3,$4)`,
    [role, storeId, kind, max],
  );
  await audit(owner.id, "Approval limit saved", `${role} ${kind} ${max}`);
  redirect("/app/approvals?saved=1");
}

export async function decideApproval(form: FormData) {
  const user = await requireUser(APPROVERS);
  const id = Number(form.get("id"));
  const approve = form.get("decision") === "approve";
  const note = text(form, "note", 200);
  const [row] = await query<{ id: number; kind: string; amount: number; maker_id: number; store_id: number | null; status: string; ref_table: string; ref_id: number }>(
    "select id, kind, amount, maker_id, store_id, status, ref_table, ref_id from approvals where id = $1", [id],
  );
  if (!row || row.status !== "pending") fail("/app/approvals", "That request is no longer waiting.");
  const limit = await limitFor(user.role, row.kind as "payout" | "topup" | "transfer", row.store_id);
  const problem = checkerProblem({ makerId: row.maker_id, checkerId: user.id, amount: row.amount, checkerLimit: limit, checkerRole: user.role });
  if (approve && problem) fail("/app/approvals", problem);
  await query(
    "update approvals set status = $1, checker_id = $2, decided_note = $3, decided_at = now() where id = $4",
    [approve ? "approved" : "rejected", user.id, note, id],
  );
  if (row.kind === "topup" && row.ref_id) {
    await query("update cash_topups set status = $1, approved_by = $2, decided_at = now() where id = $3", [
      approve ? "approved" : "rejected", user.id, row.ref_id,
    ]);
  }
  await audit(user.id, approve ? "Approval granted" : "Approval rejected", `${row.kind} ${row.amount}. ${note}`);
  revalidatePath("/app/approvals");
  redirect("/app/approvals?saved=1");
}

export async function requestTopup(form: FormData) {
  const user = await requireUser(SENIOR);
  const storeId = Number(form.get("store_id")) || await writeStoreId(user);
  const amount = Number(form.get("amount"));
  const reason = text(form, "reason", 200);
  if (!Number.isInteger(amount) || amount <= 0) fail("/app/treasury", "Enter the rupee amount.");
  if (reason.length < 5) fail("/app/treasury", "Say why the drawer needs cash.");
  const id = await tx(async (q) => {
    const number = await nextNumber(q, "cash_topups", "TU");
    const [{ id }] = await q<{ id: number }>(
      `insert into cash_topups (number, store_id, amount, reason, requested_by) values ($1,$2,$3,$4,$5) returning id`,
      [number, storeId, amount, reason, user.id],
    );
    const approvalId = await queueApproval(q, { kind: "topup", storeId, amount, makerId: user.id, refTable: "cash_topups", refId: id, note: reason });
    await q("update cash_topups set approval_id = $1 where id = $2", [approvalId, id]);
    return id;
  });
  await audit(user.id, "Cash top-up requested", `Rs ${amount} for store ${storeId} (#${id})`);
  redirect("/app/treasury?saved=1");
}

export async function disburseTopup(form: FormData) {
  const user = await requireUser(["owner", "treasury"]);
  const id = Number(form.get("id"));
  const [row] = await query<{ id: number; store_id: number; amount: number; status: string }>(
    "select id, store_id, amount, status from cash_topups where id = $1", [id],
  );
  if (!row || row.status !== "approved") fail("/app/treasury", "Approve the top-up before sending cash.");
  await tx(async (q) => {
    await q("update cash_topups set status = 'disbursed', disbursed_by = $1, disbursed_at = now() where id = $2", [user.id, id]);
    await postTopupDisbursement(q, id, row.store_id, row.amount, user.id);
  });
  await audit(user.id, "Cash top-up disbursed", `Rs ${row.amount} to store ${row.store_id}`);
  redirect("/app/treasury?saved=1");
}

export async function createTransfer(form: FormData) {
  const user = await requireUser(TREASURY_DESK);
  const kind = form.get("kind") === "gold" ? "gold" : "cash";
  const from = Number(form.get("from_store"));
  const to = Number(form.get("to_store"));
  const amount = Number(form.get("amount") || 0);
  const fine = Number(form.get("fine_g") || 0);
  if (!from || !to || from === to) fail("/app/treasury", "Choose two different stores.");
  if (kind === "cash" && (!Number.isInteger(amount) || amount <= 0)) fail("/app/treasury", "Enter the cash amount.");
  if (kind === "gold" && !(fine > 0)) fail("/app/treasury", "Enter the fine gold grams.");
  const [rate] = await query<{ rate: number }>("select (config->>'marketRate')::float8 as rate from rate_snapshots order by id desc limit 1");
  const insured = transferValue(kind, amount, fine, Number(rate?.rate ?? 0));
  const [cap] = await query<{ insurance_cap: number }>("select insurance_cap from stores where id = $1", [from]);
  await tx(async (q) => {
    const number = await nextNumber(q, "inter_transfers", "XT");
    const [{ id }] = await q<{ id: number }>(
      `insert into inter_transfers (number, kind, from_store, to_store, amount, fine_g, packets, insured_value, runner_name, note, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [number, kind, from, to, amount, fine, Number(form.get("packets") || 0), insured, text(form, "runner_name", 80), text(form, "note", 200), user.id],
    );
    await q("insert into transfer_events (transfer_id, type, note, user_id) values ($1,'created',$2,$3)", [id, text(form, "note", 200), user.id]);
    if (insuranceAlert(insured, cap?.insurance_cap ?? 0)) {
      await q("insert into transit_manifests (number, transfer_id, insured_value, cap_alert, created_by) values ($1,$2,$3,true,$4)", [
        await nextNumber(q, "transit_manifests", "MF"), id, insured, user.id,
      ]);
    }
  });
  redirect("/app/treasury?saved=1");
}

export async function advanceTransfer(form: FormData) {
  const user = await requireUser(TREASURY_DESK);
  const id = Number(form.get("id"));
  const step = text(form, "step", 20);
  const [t] = await query<{
    id: number; kind: "cash" | "gold"; from_store: number; to_store: number; amount: number; fine_g: number; status: string; verified_amount: number | null;
  }>("select id, kind, from_store, to_store, amount, fine_g::float8 as fine_g, status, verified_amount from inter_transfers where id = $1", [id]);
  if (!t) fail("/app/treasury", "Transfer not found.");
  if (step === "dispatch" && t.status === "draft") {
    await tx(async (q) => {
      await q("update inter_transfers set status = 'in_transit', dispatched_by = $1, dispatched_at = now() where id = $2", [user.id, id]);
      await q("insert into transfer_events (transfer_id, type, user_id) values ($1,'dispatched',$2)", [id, user.id]);
      await postTransferDispatch(q, t, user.id);
    });
  } else if (step === "receive" && (t.status === "in_transit" || t.status === "dispatched")) {
    const verifiedAmount = Number(form.get("verified_amount") || t.amount);
    const verifiedFine = Number(form.get("verified_fine") || t.fine_g);
    if (t.kind === "cash" && receiveVariance(t.amount, verifiedAmount)) fail("/app/treasury", "The counted cash does not match the voucher. Write it up before receiving.");
    if (t.kind === "gold" && receiveVariance(Number(t.fine_g), verifiedFine, 0.05)) fail("/app/treasury", "The received gold weight does not match. Recount before signing.");
    await tx(async (q) => {
      await q(
        "update inter_transfers set status = 'received', received_by = $1, received_at = now(), verified_amount = $2, verified_fine = $3 where id = $4",
        [user.id, verifiedAmount, verifiedFine, id],
      );
      await q("insert into transfer_events (transfer_id, type, user_id) values ($1,'received',$2)", [id, user.id]);
      await postTransferReceipt(q, { ...t, verified_amount: verifiedAmount }, user.id);
    });
  } else fail("/app/treasury", "That step is not available.");
  redirect("/app/treasury?saved=1");
}

export async function createHubLot(form: FormData) {
  const user = await requireUser(["owner", "treasury", "area_manager"]);
  const hub = Number(form.get("hub_store_id")) || await writeStoreId(user);
  const lotIds = form.getAll("lot_id").map(Number).filter((n) => n > 0);
  if (lotIds.length === 0) fail("/app/treasury", "Pick at least one store lot to pool.");
  await tx(async (q) => {
    const number = await nextNumber(q, "hub_lots", "HL");
    const [{ id }] = await q<{ id: number }>(
      "insert into hub_lots (number, hub_store_id, created_by) values ($1,$2,$3) returning id",
      [number, hub, user.id],
    );
    let fine = 0, value = 0;
    for (const lotId of lotIds) {
      const [lot] = await q<{ store_id: number; fine: number; payout: number }>(
        `select l.store_id, coalesce(sum(lt.fine),0)::float8 as fine, coalesce(sum(lt.payout),0)::int as payout
           from lots l left join lot_tickets lt on lt.lot_id = l.id where l.id = $1 group by l.store_id`,
        [lotId],
      );
      if (!lot) continue;
      await q("insert into hub_lot_packets (hub_lot_id, lot_id, store_id, fine_g) values ($1,$2,$3,$4)", [id, lotId, lot.store_id, lot.fine]);
      fine += Number(lot.fine); value += Number(lot.payout);
    }
    await q("update hub_lots set fine_g = $1, insured_value = $2 where id = $3", [fine, value, id]);
    const [hubStore] = await q<{ insurance_cap: number }>("select insurance_cap from stores where id = $1", [hub]);
    await q(
      "insert into transit_manifests (number, hub_lot_id, carrier, runner_name, vehicle, insured_value, cap_alert, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [await nextNumber(q, "transit_manifests", "MF"), id, text(form, "carrier", 80), text(form, "runner_name", 80), text(form, "vehicle", 40), value, insuranceAlert(value, hubStore?.insurance_cap ?? 0), user.id],
    );
  });
  redirect("/app/treasury?saved=1");
}

export async function saveManualBullion(form: FormData) {
  const user = await requireUser(["owner", "treasury"]);
  const rate = Number(form.get("rate"));
  if (!(rate > 1000)) fail("/app/hedge", "Enter the 24K rate per gram.");
  await query("insert into bullion_ticks (source, karat, rate) values ('manual', 24, $1)", [rate]);
  if (form.get("push") === "on") await pushHqRateToBranches(user.id, rate);
  await audit(user.id, "Bullion rate saved", String(rate));
  redirect("/app/hedge?saved=1");
}

export async function syncBullionNow() {
  await requireUser(["owner", "treasury"]);
  await syncBullion();
  redirect("/app/hedge?saved=1");
}

export async function addHedge(form: FormData) {
  const user = await requireUser(["owner", "treasury"]);
  const fine = Number(form.get("fine_g"));
  const rate = Number(form.get("rate"));
  if (!(fine > 0) || !(rate > 0)) fail("/app/hedge", "Enter grams and the hedge rate.");
  await query(
    `insert into hedge_positions (store_id, side, fine_g, rate, counterparty, trade_on, settle_on, note, created_by)
     values ($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9)`,
    [Number(form.get("store_id")) || null, form.get("side") === "long" ? "long" : "short", fine, rate,
      text(form, "counterparty", 80), text(form, "trade_on", 10) || todayIST(), text(form, "settle_on", 10) || null,
      text(form, "note", 200), user.id],
  );
  redirect("/app/hedge?saved=1");
}

export async function closeHedge(form: FormData) {
  await requireUser(["owner", "treasury"]);
  await query("update hedge_positions set status = 'closed' where id = $1", [Number(form.get("id"))]);
  redirect("/app/hedge?saved=1");
}

export async function refreshOpsAlerts() {
  await requireUser([...SENIOR, "compliance", "treasury"]);
  await refreshAlerts();
  redirect("/app/alerts?saved=1");
}

export async function saveCctvClip(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("ticket_id"));
  await query(
    `update tickets set cctv_camera = coalesce(nullif($1,''), cctv_camera), cctv_nvr = $2, cctv_clip = $3,
            cctv_from = $4::timestamptz, cctv_to = $5::timestamptz, cctv_at = coalesce(cctv_at, now())
      where id = $6`,
    [text(form, "cctv_camera", 40), text(form, "cctv_nvr", 40), text(form, "cctv_clip", 80),
      text(form, "cctv_from", 25) || null, text(form, "cctv_to", 25) || null, id],
  );
  await audit(user.id, "CCTV clip saved", `ticket ${id}`);
  redirect(`/app/tickets/${id}`);
}

export async function startHandover(form: FormData) {
  const user = await requireUser();
  const storeId = await writeStoreId(user);
  const kind = form.get("kind") === "eod_vault" ? "eod_vault" : "midday";
  await query(
    `insert into shift_handovers (store_id, day, kind, drawer_cash, packet_count, from_user, from_signed_at, note)
     values ($1,$2::date,$3,$4,$5,$6, now(), $7)`,
    [storeId, todayIST(), kind, Number(form.get("drawer_cash") || 0), Number(form.get("packet_count") || 0), user.id, text(form, "note", 200)],
  );
  redirect("/app/handover?saved=1");
}

export async function countersignHandover(form: FormData) {
  const user = await requireUser();
  const id = Number(form.get("id"));
  const [row] = await query<{ from_user: number }>("select from_user from shift_handovers where id = $1", [id]);
  if (!row) fail("/app/handover", "Handover not found.");
  if (row.from_user === user.id) fail("/app/handover", "A second person must sign.");
  await query("update shift_handovers set to_user = $1, to_signed_at = now() where id = $2 and to_user is null", [user.id, id]);
  redirect("/app/handover?saved=1");
}

export async function saveTarget(form: FormData) {
  await requireUser(["owner", "area_manager"]);
  await query(
    `insert into staff_targets (user_id, store_id, month, gram_target, incentive_per_gram)
     values ($1,$2,$3::date,$4,$5)
     on conflict (user_id, month) do update set gram_target = excluded.gram_target, incentive_per_gram = excluded.incentive_per_gram`,
    [Number(form.get("user_id")), Number(form.get("store_id")) || null, text(form, "month", 10) || todayIST().slice(0, 8) + "01",
      Number(form.get("gram_target") || 0), Number(form.get("incentive_per_gram") || 0)],
  );
  redirect("/app/staff?saved=1");
}

export async function ackSop() {
  const user = await requireUser();
  const [sop] = await query<{ id: number }>("select id from sop_versions order by id desc limit 1");
  if (sop) await query("insert into sop_acks (user_id, sop_id) values ($1,$2) on conflict do nothing", [user.id, sop.id]);
  redirect("/app/sop?saved=1");
}

export async function issueToken(form: FormData) {
  const user = await requireUser();
  const storeId = await writeStoreId(user);
  const day = todayIST();
  const [{ n }] = await query<{ n: number }>("select coalesce(max(token),0)::int + 1 as n from queue_tokens where store_id = $1 and day = $2::date", [storeId, day]);
  await query("insert into queue_tokens (store_id, day, token, name, phone) values ($1,$2::date,$3,$4,$5)", [
    storeId, day, n, text(form, "name", 80), text(form, "phone", 15),
  ]);
  redirect("/app/queue?saved=1");
}

export async function setTokenStatus(form: FormData) {
  await requireUser();
  await query("update queue_tokens set status = $1 where id = $2", [text(form, "status", 12), Number(form.get("id"))]);
  redirect("/app/queue");
}

export async function saveReferral(form: FormData) {
  const user = await requireUser(["owner", "manager", "area_manager", "marketing"]);
  const code = text(form, "code", 16).toUpperCase();
  if (code.length < 3) fail("/app/referrals", "Enter a referral code.");
  await query(
    `insert into referral_codes (code, partner_name, phone, store_id, commission_bps, created_by)
     values ($1,$2,$3,$4,$5,$6)`,
    [code, text(form, "partner_name", 80), text(form, "phone", 15), await viewStoreId(user), Number(form.get("commission_bps") || 50), user.id],
  );
  redirect("/app/referrals?saved=1");
}

export async function bookAppointment(form: FormData) {
  const user = await requireUser();
  const pin = text(form, "pincode", 6);
  const routes = await query<{ pincode: string; store_id: number }>("select pincode, store_id from pincode_routes");
  const fallback = await writeStoreId(user);
  const storeId = pin ? routePincode(pin, routes.map((r) => ({ pincode: r.pincode, storeId: r.store_id })), fallback) : fallback;
  const phone = mobile(text(form, "phone", 15));
  if (!phone) fail("/app/appointments", "Enter a 10-digit mobile.");
  await query(
    `insert into appointments (store_id, name, phone, slot_at, address, created_by) values ($1,$2,$3,$4::timestamptz,$5,$6)`,
    [storeId, text(form, "name", 80), phone, text(form, "slot_at", 25), text(form, "address", 200), user.id],
  );
  redirect("/app/appointments?saved=1");
}

export async function savePincodeRoute(form: FormData) {
  await requireUser(["owner"]);
  const pin = text(form, "pincode", 6);
  if (!/^[1-9][0-9]{5}$/.test(pin)) fail("/app/appointments", "PIN is 6 digits.");
  await query("insert into pincode_routes (pincode, store_id) values ($1,$2) on conflict (pincode) do update set store_id = excluded.store_id", [
    pin, Number(form.get("store_id")),
  ]);
  redirect("/app/appointments?saved=1");
}

export async function accrueReferral(ticketId: number, code: string, payout: number) {
  if (!code) return;
  const [row] = await query<{ id: number; commission_bps: number }>("select id, commission_bps from referral_codes where code = $1 and active", [code.toUpperCase()]);
  if (!row) return;
  await query(
    `insert into referral_ledger (code_id, ticket_id, payout, commission) values ($1,$2,$3,$4) on conflict do nothing`,
    [row.id, ticketId, payout, referralCommission(payout, row.commission_bps)],
  );
}

