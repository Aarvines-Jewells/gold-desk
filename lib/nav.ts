/** Department-grouped navigation. Pure: no database. */

import { roleHome } from "./access.ts";
import {
  BOOKS, CAN_WRITE_TICKETS, COMPLIANCE_DESK, HR_DESK, LEADS_DESK, MARKETING_DESK, SENIOR, TREASURY_DESK,
  type Role,
} from "./rbac.ts";

export type NavIcon =
  | "tickets" | "new" | "rates" | "reports" | "stock" | "invoices" | "register" | "holds"
  | "settings" | "audit" | "board" | "desk" | "day" | "books" | "dispatch" | "leads" | "staff" | "stores"
  | "leave" | "payroll" | "docs" | "marketing" | "follow" | "appoint" | "refer" | "security" | "sop"
  | "alerts" | "radar" | "hedge" | "queue" | "handover" | "customers" | "expenses" | "vendors"
  | "approvals" | "treasury" | "police" | "str" | "overview";

export interface NavLink { href: string; label: string; icon: NavIcon }
export interface NavGroup { id: string; title: string; links: NavLink[] }

const L = {
  overview: { href: "/app/overview", label: "Command", icon: "overview" },
  desk: { href: "/app/desk", label: "Today", icon: "desk" },
  tickets: { href: "/app", label: "Tickets", icon: "tickets" },
  add: { href: "/app/tickets/new", label: "New ticket", icon: "new" },
  day: { href: "/app/day", label: "Day", icon: "day" },
  queue: { href: "/app/queue", label: "Queue", icon: "queue" },
  handover: { href: "/app/handover", label: "Handover", icon: "handover" },
  appointments: { href: "/app/appointments", label: "Appointments", icon: "appoint" },
  customers: { href: "/app/customers", label: "Customers", icon: "customers" },
  marketing: { href: "/app/marketing", label: "Marketing", icon: "marketing" },
  leads: { href: "/app/leads", label: "Leads", icon: "leads" },
  followups: { href: "/app/followups", label: "Follow-ups", icon: "follow" },
  referrals: { href: "/app/referrals", label: "Referrals", icon: "refer" },
  stock: { href: "/app/lots", label: "Stock and lots", icon: "stock" },
  dispatch: { href: "/app/dispatch", label: "Dispatch", icon: "dispatch" },
  register: { href: "/app/register", label: "Register", icon: "register" },
  treasury: { href: "/app/treasury", label: "Treasury", icon: "treasury" },
  approvals: { href: "/app/approvals", label: "Approvals", icon: "approvals" },
  hedge: { href: "/app/hedge", label: "Hedge", icon: "hedge" },
  books: { href: "/app/books", label: "Books", icon: "books" },
  expenses: { href: "/app/expenses", label: "Expenses", icon: "expenses" },
  vendors: { href: "/app/vendors", label: "Vendors", icon: "vendors" },
  invoices: { href: "/app/invoices", label: "Invoices", icon: "invoices" },
  reports: { href: "/app/reports", label: "Reports", icon: "reports" },
  staff: { href: "/app/staff", label: "Staff", icon: "staff" },
  leave: { href: "/app/staff/leave", label: "Leave", icon: "leave" },
  payroll: { href: "/app/staff/payroll", label: "Payroll", icon: "payroll" },
  documents: { href: "/app/staff/documents", label: "Documents", icon: "docs" },
  holds: { href: "/app/holds", label: "Hold list", icon: "holds" },
  police: { href: "/app/police", label: "Police", icon: "police" },
  alerts: { href: "/app/alerts", label: "Alerts", icon: "alerts" },
  radar: { href: "/app/radar", label: "Radar", icon: "radar" },
  str: { href: "/app/str", label: "STR drafts", icon: "str" },
  stores: { href: "/app/stores", label: "Stores", icon: "stores" },
  rates: { href: "/app/rates", label: "Payout rates", icon: "rates" },
  settings: { href: "/app/settings", label: "Settings", icon: "settings" },
  audit: { href: "/app/audit", label: "Audit log", icon: "audit" },
  security: { href: "/app/security", label: "Security", icon: "security" },
  sop: { href: "/app/sop", label: "What to do", icon: "sop" },
  board: { href: "/", label: "Rate board", icon: "board" },
} as const satisfies Record<string, NavLink>;

function group(id: string, title: string, links: Array<NavLink | false | null | undefined>): NavGroup | null {
  const kept = links.filter((l): l is NavLink => Boolean(l));
  return kept.length ? { id, title, links: kept } : null;
}

export function navForRole(role: Role): {
  home: string;
  groups: NavGroup[];
  links: NavLink[];
  tabs: NavLink[];
  cta: NavLink | null;
} {
  const owner = role === "owner";
  const senior = SENIOR.includes(role);
  const books = BOOKS.includes(role);
  const write = CAN_WRITE_TICKETS.includes(role);
  const marketing = role === "marketing";
  const hr = role === "hr";
  const counterish = role === "counter" || role === "appraiser" || role === "field";

  const groups = [
    group("command", "Command", [
      (owner || role === "area_manager") && L.overview,
      (owner || senior || role === "treasury") && L.desk,
      !marketing && !hr && L.day,
      (owner || senior || role === "compliance" || role === "treasury") && L.alerts,
      (owner || role === "area_manager" || role === "treasury" || role === "accountant") && L.radar,
    ]),
    group("sales", "Sales & Counter", [
      !marketing && !hr && L.tickets,
      write && L.add,
      !marketing && !hr && L.queue,
      !marketing && !hr && L.handover,
      !hr && L.appointments,
      senior && L.customers,
    ]),
    group("marketing", "Marketing", [
      (MARKETING_DESK.includes(role) || owner) && L.marketing,
      LEADS_DESK.includes(role) && L.leads,
      LEADS_DESK.includes(role) && L.followups,
      (senior || marketing) && L.referrals,
    ]),
    group("ops", "Operations & Vault", [
      (senior || role === "treasury") && L.stock,
      (senior || role === "treasury") && L.dispatch,
      (senior || role === "treasury") && L.register,
      TREASURY_DESK.includes(role) && L.treasury,
      (senior || role === "treasury") && L.approvals,
      (owner || role === "treasury") && L.hedge,
    ]),
    group("finance", "Finance & Books", [
      books && L.books,
      books && L.expenses,
      books && L.vendors,
      books && L.invoices,
      books && L.reports,
    ]),
    group("hr", "HR & People", [
      L.staff,
      L.leave,
      HR_DESK.includes(role) && L.payroll,
      L.documents,
    ]),
    group("compliance", "Compliance", [
      COMPLIANCE_DESK.includes(role) && L.holds,
      COMPLIANCE_DESK.includes(role) && L.police,
      owner && L.str,
    ]),
    group("admin", "Admin", [
      owner && L.stores,
      owner && L.rates,
      owner && L.settings,
      owner && L.audit,
      L.security,
      L.sop,
      L.board,
    ]),
  ].filter((g): g is NavGroup => g !== null);

  // Counter staff still open Staff for check-in. Marketing does not.
  const visible = marketing
    ? groups.filter((g) => g.id === "marketing" || g.id === "admin" || g.id === "sales").map((g) => ({
        ...g,
        links: g.links.filter((l) =>
          ["/app/marketing", "/app/leads", "/app/followups", "/app/appointments", "/app/referrals", "/app/security", "/app/sop", "/"].includes(l.href),
        ),
      })).filter((g) => g.links.length)
    : hr
      ? groups.filter((g) => g.id === "hr" || g.id === "admin").map((g) => ({
          ...g,
          links: g.links.filter((l) =>
            ["/app/staff", "/app/staff/leave", "/app/staff/payroll", "/app/staff/documents", "/app/security", "/app/sop", "/"].includes(l.href),
          ),
        })).filter((g) => g.links.length)
      : groups.map((g) => g.id === "hr" && !hr
          ? { ...g, links: g.links.filter((l) => l.href !== "/app/staff/payroll" || HR_DESK.includes(role)) }
          : g);

  const links = visible.flatMap((g) => g.links);
  const tabs: NavLink[] = owner || role === "area_manager" ? [L.overview, L.tickets, L.add, L.day]
    : senior ? [L.desk, L.tickets, L.add, L.day]
    : marketing ? [L.marketing, L.leads, L.followups, L.appointments]
    : hr ? [L.staff, L.leave, L.payroll, L.documents]
    : role === "accountant" || role === "treasury" ? [L.tickets, L.books, L.invoices, L.day]
    : role === "compliance" ? [L.holds, L.police, L.alerts, L.sop]
    : counterish ? [L.tickets, L.add, L.day, L.board]
    : [L.tickets, L.add, L.day, L.board];

  return {
    home: roleHome(role),
    groups: visible,
    links,
    tabs,
    cta: write ? L.add : marketing ? L.leads : hr ? L.leave : null,
  };
}
