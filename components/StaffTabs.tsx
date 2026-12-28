import Link from "next/link";

const TABS = [
  { href: "/app/staff", label: "Staff" },
  { href: "/app/staff/leave", label: "Leave" },
  { href: "/app/staff/payroll", label: "Payroll" },
  { href: "/app/staff/documents", label: "Documents" },
];

export function StaffTabs({ current }: { current: string }) {
  return (
    <nav className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Staff">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={t.href === current ? "btn" : "btn-ghost"}>{t.label}</Link>
      ))}
    </nav>
  );
}
