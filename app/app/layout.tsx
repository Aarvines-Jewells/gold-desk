import Link from "next/link";
import { logout } from "@/app/actions";
import { SENIOR, requireUser } from "@/lib/auth";
import { getBrand } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const brand = await getBrand();
  const senior = SENIOR.includes(user.role);
  const books = senior || user.role === "accountant";
  return (
    <div>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <Link href="/app" className="text-lg font-bold text-amber-800">{brand.brandName}</Link>
          <nav className="flex flex-1 flex-wrap gap-4 text-sm font-medium text-stone-700">
            <Link href="/app" className="hover:text-amber-800">Tickets</Link>
            {senior && <Link href="/app/register" className="hover:text-amber-800">Register</Link>}
            {senior && <Link href="/app/lots" className="hover:text-amber-800">Stock and lots</Link>}
            {books && <Link href="/app/invoices" className="hover:text-amber-800">Invoices</Link>}
            {books && <Link href="/app/reports" className="hover:text-amber-800">Reports</Link>}
            {senior && <Link href="/app/holds" className="hover:text-amber-800">Hold list</Link>}
            {user.role === "owner" && <Link href="/app/rates" className="hover:text-amber-800">Payout rates</Link>}
            {user.role === "owner" && <Link href="/app/settings" className="hover:text-amber-800">Settings</Link>}
            {user.role === "owner" && <Link href="/app/audit" className="hover:text-amber-800">Audit log</Link>}
            <Link href="/" className="hover:text-amber-800">Public rate board</Link>
          </nav>
          <form action={logout} className="flex items-center gap-3 text-sm text-stone-600">
            <span>{user.name} ({user.role})</span>
            <button className="btn-ghost">Sign out</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-4">{children}</main>
    </div>
  );
}
