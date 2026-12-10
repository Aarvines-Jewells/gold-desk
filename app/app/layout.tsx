import { logout } from "@/app/actions";
import { AppNav, type NavLink } from "@/components/AppNav";
import { CAN_WRITE_TICKETS, SENIOR, requireUser } from "@/lib/auth";
import { getBrand } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const brand = await getBrand();
  const senior = SENIOR.includes(user.role);
  const owner = user.role === "owner";
  const books = senior || user.role === "accountant";

  const tickets: NavLink = { href: "/app", label: "Tickets", icon: "tickets" };
  const add: NavLink = { href: "/app/tickets/new", label: "New ticket", icon: "new" };
  const rates: NavLink = { href: "/app/rates", label: "Payout rates", icon: "rates" };
  const reports: NavLink = { href: "/app/reports", label: "Reports", icon: "reports" };
  const stock: NavLink = { href: "/app/lots", label: "Stock and lots", icon: "stock" };
  const invoices: NavLink = { href: "/app/invoices", label: "Invoices", icon: "invoices" };
  const board: NavLink = { href: "/", label: "Rate board", icon: "board" };

  const links: NavLink[] = [
    tickets,
    ...(CAN_WRITE_TICKETS.includes(user.role) ? [add] : []),
    ...(senior ? [{ href: "/app/register", label: "Register", icon: "register" } as NavLink, stock] : []),
    ...(books ? [invoices, reports] : []),
    ...(senior ? [{ href: "/app/holds", label: "Hold list", icon: "holds" } as NavLink] : []),
    ...(owner ? [rates, { href: "/app/settings", label: "Settings", icon: "settings" } as NavLink, { href: "/app/audit", label: "Audit log", icon: "audit" } as NavLink] : []),
    board,
  ];
  // The phone tab bar holds the four things each role reaches for most; the rest sit under More.
  const tabs: NavLink[] = owner ? [tickets, add, rates, reports]
    : senior ? [tickets, add, stock, reports]
    : user.role === "accountant" ? [tickets, invoices, reports]
    : [tickets, add, board];

  return (
    <div>
      <AppNav brandName={brand.brandName} userName={user.name} role={user.role} tabs={tabs} links={links} logout={logout} />
      <main className="mx-auto max-w-5xl px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-4 md:pb-10">{children}</main>
    </div>
  );
}
