import "server-only";
import type { Query } from "./db";
import {
  assessVelocity, hasFuzzyMatch, identityMatch, needsCustodyHold, strongMatch,
  type ComplianceSettings, type PersonKeys, type VelocityFlag, type Visit,
} from "./compliance-rules";
import { holdMatch } from "./data";
import { phoneKey, todayIST } from "./rules";

type Row = {
  id: number; number: string; status: string; on: string; phone: string; customer_name: string; address: string | null;
  legal_name: string | null; dob: string | null; kyc_address: string | null; id_number: string | null; id_type: string | null;
  aadhaar_last4: string | null; photo: string | null; photo_file: number | null; cash: number; pieces: number; small_pieces: number;
  account_no: string | null; upi_id: string | null; lot_status: string | null;
};

const keysOf = (r: Row): PersonKeys => ({
  phone: r.phone,
  idNumber: r.id_number ?? undefined,
  pan: r.id_type === "pan" ? r.id_number ?? undefined : undefined,
  account: r.account_no ?? undefined,
  upi: r.upi_id ?? undefined,
  aadhaarLast4: r.aadhaar_last4 ?? undefined,
  name: r.legal_name || r.customer_name,
  dob: r.dob ?? undefined,
  address: r.kyc_address || r.address || undefined,
  photoHash: r.photo ?? undefined,
});

const compact = (s: string | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Candidate tickets by indexed identity keys. Name and date of birth alone are not a lookup key. */
async function candidateRows(q: Query, self: PersonKeys, exceptId: number, smallGrams: number): Promise<Row[]> {
  const phone = phoneKey(self.phone ?? "");
  const id = compact(self.idNumber);
  const pan = compact(self.pan);
  const last4 = (self.aadhaarLast4 ?? "").replace(/\D/g, "");
  const account = compact(self.account);
  const upi = (self.upi ?? "").trim().toLowerCase();
  if (!phone && id.length < 5 && pan.length !== 10 && last4.length !== 4 && account.length < 9 && !upi.includes("@") && !self.photoHash) {
    return [];
  }
  return q<Row>(
    `select t.id, t.number, t.status,
            to_char(coalesce(t.signed_at, t.created_at) at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as on,
            t.phone, t.customer_name, t.address,
            k.legal_name, to_char(k.dob, 'YYYY-MM-DD') as dob, k.address as kyc_address, k.id_number, k.id_type, k.aadhaar_last4,
            (select sha256 from files f where f.id = k.photo_file) as photo, k.photo_file,
            coalesce((select sum(p.amount) from payments p where p.ticket_id = t.id and p.mode = 'cash' and p.reversed_at is null), 0)::int as cash,
            coalesce((select count(*) from ticket_items it where it.ticket_id = t.id and it.stage = 'quote'), 0)::int as pieces,
            coalesce((select count(*) from ticket_items it where it.ticket_id = t.id and it.stage = 'quote' and it.gross_weight <= $1), 0)::int as small_pieces,
            (select p.account_no from payments p where p.ticket_id = t.id and p.account_no is not null order by p.id desc limit 1) as account_no,
            (select p.upi_id from payments p where p.ticket_id = t.id and p.upi_id is not null order by p.id desc limit 1) as upi_id,
            (select l.status from lot_tickets lt join lots l on l.id = lt.lot_id where lt.ticket_id = t.id) as lot_status
       from tickets t
       left join ticket_kyc k on k.ticket_id = t.id
      where t.status <> 'void' and t.id <> $2
        and (
          ($3 <> '' and t.phone_key = $3)
          or ($4 <> '' and k.id_key = $4)
          or ($5 <> '' and k.id_type = 'pan' and k.id_key = $5)
          or ($6 <> '' and k.aadhaar_last4 = $6)
          or ($7 <> '' and exists (select 1 from payments p where p.ticket_id = t.id and upper(regexp_replace(coalesce(p.account_no,''), '[^A-Z0-9]', '', 'g')) = $7))
          or ($8 <> '' and exists (select 1 from payments p where p.ticket_id = t.id and lower(coalesce(p.upi_id,'')) = $8))
          or ($9 <> '' and exists (select 1 from files f where f.id = k.photo_file and f.sha256 = $9))
        )`,
    [smallGrams, exceptId, phone, id.length >= 5 ? id : "", pan.length === 10 ? pan : "", last4.length === 4 ? last4 : "",
      account.length >= 9 ? account : "", upi.includes("@") ? upi : "", self.photoHash ?? ""],
  );
}

export async function linkedVisits(q: Query, self: PersonKeys, exceptId: number, cfg: ComplianceSettings): Promise<{ visits: Visit[]; tickets: { id: number; number: string; why: string; photo: number | null }[] }> {
  const all = await candidateRows(q, self, exceptId, cfg.smallGrams);
  const mine = all.filter((r) => strongMatch(identityMatch(self, keysOf(r))));
  return {
    visits: mine.filter((r) => r.status === "signed" || r.status === "declined").map((r) => ({
      on: r.on, cash: r.cash, pieces: r.pieces, smallPieces: r.small_pieces, signed: r.status === "signed",
    })),
    tickets: mine.map((r) => ({ id: r.id, number: r.number, why: identityMatch(self, keysOf(r)).join(", "), photo: r.photo_file })),
  };
}

export async function velocityForTicket(q: Query, ticketId: number, self: PersonKeys, pieces: { gross: number }[], cfg: ComplianceSettings, cashCap: number): Promise<{
  flags: VelocityFlag[]; blockCash: boolean; needsReview: boolean; cash7: number; cash30: number; today: number;
}> {
  const linked = await linkedVisits(q, self, ticketId, cfg);
  const today = todayIST();
  const current: Visit = {
    on: today,
    cash: 0,
    pieces: pieces.length,
    smallPieces: pieces.filter((p) => p.gross <= cfg.smallGrams).length,
    signed: true,
  };
  const assessed = assessVelocity(current, linked.visits, cfg, cashCap);
  const todayCash = linked.visits.filter((v) => v.on === today).reduce((s, v) => s + v.cash, 0);
  return { ...assessed, today: todayCash };
}

export async function cashAcrossPerson(q: Query, self: PersonKeys, cfg: ComplianceSettings): Promise<{ today: number; days7: number; days30: number }> {
  const linked = await linkedVisits(q, self, 0, cfg);
  const today = todayIST();
  const sum = (days: number) => linked.visits.filter((v) => v.on <= today && (Date.parse(today) - Date.parse(v.on)) / 86_400_000 <= days).reduce((s, v) => s + v.cash, 0);
  return { today: linked.visits.filter((v) => v.on === today).reduce((s, v) => s + v.cash, 0), days7: sum(7), days30: sum(30) };
}

export function selfKeys(ticket: { phone: string; customer_name: string; address: string | null }, kyc: { legal_name: string; dob: string; address: string; id_number: string; id_type: string; aadhaar_last4: string | null } | null, photo?: string | null): PersonKeys {
  return {
    phone: phoneKey(ticket.phone),
    name: kyc?.legal_name || ticket.customer_name,
    dob: kyc?.dob,
    address: kyc?.address || ticket.address || undefined,
    idNumber: kyc?.id_number,
    pan: kyc?.id_type === "pan" ? kyc.id_number : undefined,
    aadhaarLast4: kyc?.aadhaar_last4 ?? undefined,
    photoHash: photo ?? undefined,
  };
}

export async function custodyRisk(
  q: Query,
  ticket: { id: number; phone: string; customer_name: string; address: string | null; flags: string[] },
  kyc: { legal_name: string; dob: string; address: string; id_number: string; id_type: string; aadhaar_last4: string | null } | null,
  pieces: { gross: number }[],
  policy: ComplianceSettings,
  cashCap: number,
): Promise<{ flagged: boolean; velocity: boolean; fuzzy: boolean; policeHold: boolean }> {
  const self = selfKeys(ticket, kyc);
  const [velocity, linked, police] = await Promise.all([
    velocityForTicket(q, ticket.id, self, pieces, policy, cashCap),
    linkedVisits(q, self, ticket.id, policy),
    holdMatch({ phone: ticket.phone, idNumber: kyc?.id_number, name: kyc?.legal_name || ticket.customer_name, address: kyc?.address || ticket.address || undefined }, q),
  ]);
  const fuzzy = linked.tickets.some((t) => hasFuzzyMatch(t.why.split(", ")));
  const flagged = needsCustodyHold({ staffFlags: ticket.flags, velocity: velocity.needsReview, fuzzy, policeHold: police !== null });
  return { flagged, velocity: velocity.needsReview, fuzzy, policeHold: police !== null };
}

export type HoldHit = { id: number; number: string; status: string; lot_status: string | null; why: string };

/** Past tickets that match a hold, including ones already in a lot. */
export async function ticketsMatchingHold(q: Query, hold: PersonKeys): Promise<HoldHit[]> {
  const all = await candidateRows(q, hold, 0, 3);
  return all.filter((r) => strongMatch(identityMatch(hold, keysOf(r)))).map((r) => ({
    id: r.id, number: r.number, status: r.status, lot_status: r.lot_status, why: identityMatch(hold, keysOf(r)).join(", "),
  }));
}

/** Soft name+DOB hints for the counter. They do not block cash or start a holding period. */
export async function nameDobHints(q: Query, self: PersonKeys, exceptId: number): Promise<{ id: number; number: string }[]> {
  if (!self.name || !self.dob) return [];
  const rows = await q<{ id: number; number: string; legal_name: string | null; customer_name: string; dob: string | null }>(
    `select t.id, t.number, k.legal_name, t.customer_name, to_char(k.dob, 'YYYY-MM-DD') as dob
       from tickets t join ticket_kyc k on k.ticket_id = t.id
      where t.status <> 'void' and t.id <> $1 and k.dob = $2::date
      limit 20`,
    [exceptId, self.dob],
  );
  return rows.filter((r) => identityMatch(self, { name: r.legal_name || r.customer_name, dob: r.dob ?? undefined }).includes("name-dob"))
    .map((r) => ({ id: r.id, number: r.number }));
}
