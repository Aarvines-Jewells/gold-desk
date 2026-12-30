/** Roles, store scope and maker-checker limits. Pure: no database. */

export const ROLES = [
  "owner", "manager", "counter", "field", "accountant",
  "area_manager", "appraiser", "compliance", "treasury",
  "marketing", "hr",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  counter: "Counter",
  field: "Field",
  accountant: "Accountant",
  area_manager: "Area manager",
  appraiser: "Appraiser",
  compliance: "Compliance officer",
  treasury: "Central treasury",
  marketing: "Marketing",
  hr: "HR",
};

/** Sees every store, or a mapped set of stores. */
export const MULTI_STORE: Role[] = ["owner", "area_manager", "treasury", "compliance", "marketing", "hr"];
export const CAN_WRITE_TICKETS: Role[] = ["owner", "manager", "counter", "field", "area_manager", "appraiser"];
export const CAN_PAY: Role[] = ["owner", "manager", "counter", "field", "accountant", "area_manager", "treasury"];
export const SENIOR: Role[] = ["owner", "manager", "area_manager"];
export const COMPLIANCE_DESK: Role[] = ["owner", "manager", "area_manager", "compliance"];
export const BOOKS: Role[] = ["owner", "manager", "area_manager", "accountant", "treasury"];
export const TREASURY_DESK: Role[] = ["owner", "manager", "area_manager", "treasury", "accountant"];
export const APPROVERS: Role[] = ["owner", "manager", "area_manager", "treasury"];
export const TOTP_ROLES: Role[] = ["owner", "manager", "area_manager", "treasury", "compliance"];

export const DEFAULT_LIMITS: Record<string, Record<Role, number>> = {
  payout: {
    counter: 50_000, field: 50_000, appraiser: 50_000, accountant: 50_000,
    manager: 200_000, treasury: 200_000, area_manager: 500_000, compliance: 0, owner: 2_000_000_000,
    marketing: 0, hr: 0,
  },
  topup: {
    counter: 0, field: 0, appraiser: 0, accountant: 0,
    manager: 200_000, treasury: 2_000_000_000, area_manager: 500_000, compliance: 0, owner: 2_000_000_000,
    marketing: 0, hr: 0,
  },
  transfer: {
    counter: 0, field: 0, appraiser: 0, accountant: 0,
    manager: 200_000, treasury: 2_000_000_000, area_manager: 500_000, compliance: 0, owner: 2_000_000_000,
    marketing: 0, hr: 0,
  },
};

export const MARKETING_DESK: Role[] = ["owner", "manager", "area_manager", "marketing"];
export const LEADS_DESK: Role[] = ["owner", "manager", "area_manager", "marketing"];
export const HR_DESK: Role[] = ["owner", "accountant", "area_manager", "manager", "hr"];
export const HR_EDIT: Role[] = ["owner", "accountant", "area_manager", "hr"];
export const PAYROLL_PAY: Role[] = ["owner", "accountant", "hr"];

export function defaultLimit(role: Role, kind: "payout" | "topup" | "transfer"): number {
  return DEFAULT_LIMITS[kind][role] ?? 0;
}

/** Maker may complete the action alone when the amount is within their limit. */
export function needsChecker(amount: number, makerLimit: number): boolean {
  return amount > makerLimit;
}

/** A checker must be a different person and must themselves be allowed that amount. */
export function checkerProblem(p: {
  makerId: number; checkerId: number; amount: number; checkerLimit: number; checkerRole: Role;
}): string | null {
  if (p.makerId === p.checkerId) return "The person who asked cannot also approve.";
  if (!APPROVERS.includes(p.checkerRole) && p.checkerRole !== "owner") return "This role cannot approve.";
  if (p.amount > p.checkerLimit) return "This amount is above your approval limit.";
  return null;
}

export function canAccessStore(role: Role, homeStore: number | null, mapped: number[], storeId: number): boolean {
  if (role === "owner") return true;
  if (mapped.includes(storeId)) return true;
  return homeStore === storeId;
}

export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function ipAllowed(allowlist: string, ip: string): boolean {
  const list = allowlist.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) return true;
  const clean = ip.replace(/^::ffff:/, "");
  return list.some((entry) => entry === clean || entry === ip);
}

export function geofenceOk(p: {
  lat: number | null; lng: number | null; radiusM: number;
  userLat: number | null; userLng: number | null;
}): boolean {
  if (!p.radiusM || p.lat == null || p.lng == null) return true;
  if (p.userLat == null || p.userLng == null) return false;
  return haversineM(p.lat, p.lng, p.userLat, p.userLng) <= p.radiusM;
}
