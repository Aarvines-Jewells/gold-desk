import { logout } from "@/app/actions";
import { AppNav, type NavLink } from "@/components/AppNav";
import { StoreSwitcher } from "@/components/StoreSwitcher";
import { BOOKS, CAN_WRITE_TICKETS, COMPLIANCE_DESK, MULTI_STORE, SENIOR, TREASURY_DESK, requireUser } from "@/lib/auth";
import { getBrand } from "@/lib/data";
import { storesForUser, viewStoreId } from "@/lib/scope";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [brand, stores, view] = await Promise.all([getBrand(), storesForUser(user, user.role === "owner"), viewStoreId(user)]);
  const senior = SENIOR.includes(user.role);
  const owner = user.role === "owner";
  const books = BOOKS.includes(user.role);
  const multi = MULTI_STORE.includes(user.role);

  const tickets: NavLink = { href: "/app", label: "Tickets", icon: "tickets" };
  const add: NavLink = { href: "/app/tickets/new", label: "New ticket", icon: "new" };
  const overview: NavLink = { href: "/app/overview", label: "Command", icon: "reports" };
  const desk: NavLink = { href: "/app/desk", label: "Today", icon: "desk" };
  const day: NavLink = { href: "/app/day", label: "Day", icon: "day" };
  const rates: NavLink = { href: "/app/rates", label: "Payout rates", icon: "rates" };
  const reports: NavLink = { href: "/app/reports", label: "Reports", icon: "reports" };
  const stock: NavLink = { href: "/app/lots", label: "Stock and lots", icon: "stock" };
  const invoices: NavLink = { href: "/app/invoices", label: "Invoices", icon: "invoices" };
  const ledger: NavLink = { href: "/app/books", label: "Books", icon: "books" };
  const dispatch: NavLink = { href: "/app/dispatch", label: "Dispatch", icon: "dispatch" };
  const leads: NavLink = { href: "/app/leads", label: "Leads", icon: "leads" };
  const staff: NavLink = { href: "/app/staff", label: "Staff", icon: "staff" };
  const board: NavLink = { href: "/", label: "Rate board", icon: "board" };

  const links: NavLink[] = [
    ...(owner || user.role === "area_manager" ? [overview] : []),
    ...(owner || senior || user.role === "treasury" ? [desk] : []),
    tickets,
    ...(CAN_WRITE_TICKETS.includes(user.role) ? [add] : []),
    day,
    { href: "/app/queue", label: "Queue", icon: "tickets" },
    { href: "/app/handover", label: "Handover", icon: "day" },
    ...(senior || user.role === "treasury" ? [stock, dispatch, { href: "/app/register", label: "Register", icon: "register" } as NavLink] : []),
    ...(TREASURY_DESK.includes(user.role) ? [{ href: "/app/treasury", label: "Treasury", icon: "books" } as NavLink] : []),
    ...(senior || user.role === "treasury" ? [{ href: "/app/approvals", label: "Approvals", icon: "holds" } as NavLink] : []),
    ...(books ? [ledger, { href: "/app/expenses", label: "Expenses", icon: "books" } as NavLink, { href: "/app/vendors", label: "Vendors", icon: "books" } as NavLink, invoices, reports] : []),
    ...(senior ? [leads, { href: "/app/followups", label: "Follow-ups", icon: "leads" } as NavLink, { href: "/app/customers", label: "Customers", icon: "leads" } as NavLink, { href: "/app/referrals", label: "Referrals", icon: "leads" } as NavLink] : []),
    { href: "/app/appointments", label: "Appointments", icon: "leads" },
    ...(owner ? [{ href: "/app/marketing", label: "Marketing", icon: "leads" } as NavLink] : []),
    staff,
    ...(COMPLIANCE_DESK.includes(user.role) ? [{ href: "/app/holds", label: "Hold list", icon: "holds" } as NavLink, { href: "/app/police", label: "Police", icon: "holds" } as NavLink] : []),
    { href: "/app/alerts", label: "Alerts", icon: "holds" },
    ...(owner || user.role === "area_manager" || user.role === "treasury" ? [{ href: "/app/radar", label: "Radar", icon: "reports" } as NavLink] : []),
    ...(owner || user.role === "treasury" ? [{ href: "/app/hedge", label: "Hedge", icon: "rates" } as NavLink] : []),
    { href: "/app/security", label: "Security", icon: "settings" },
    { href: "/app/sop", label: "What to do", icon: "audit" },
    ...(owner ? [{ href: "/app/str", label: "STR drafts", icon: "audit" } as NavLink] : []),
    ...(owner ? [{ href: "/app/stores", label: "Stores", icon: "stores" } as NavLink, rates, { href: "/app/settings", label: "Settings", icon: "settings" } as NavLink, { href: "/app/audit", label: "Audit log", icon: "audit" } as NavLink] : []),
    board,
  ];
  const tabs: NavLink[] = owner ? [overview, tickets, add, day]
    : user.role === "area_manager" ? [overview, tickets, add, day]
    : senior ? [desk, tickets, add, day]
    : user.role === "accountant" || user.role === "treasury" ? [tickets, ledger, invoices, day]
    : [tickets, add, day, board];

  return (
    <div>
      <AppNav brandName={brand.brandName} userName={user.name} role={user.role} tabs={tabs} links={links} logout={logout} />
      <main className="mx-auto min-w-0 max-w-5xl px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-4 md:pb-10">
        <StoreSwitcher stores={stores.filter((s) => owner || multi || s.id === view)} current={view} owner={owner || multi} />
        {children}
      </main>
    </div>
  );
}
