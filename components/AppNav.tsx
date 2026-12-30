"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { NavGroup, NavIcon, NavLink } from "@/lib/nav";

export type { NavIcon, NavLink };

const PATHS: Record<NavIcon | "more" | "close" | "collapse", string[]> = {
  tickets: ["M5 4h14v16l-3-2-2 2-2-2-2 2-2-2-3 2z", "M9 9h6", "M9 13h6"],
  new: ["M12 5v14", "M5 12h14"],
  rates: ["M4 19h16", "M7 16V9", "M12 16V5", "M17 16v-4"],
  reports: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h6", "M9 17h6"],
  stock: ["M4 8l8-4 8 4-8 4z", "M4 8v8l8 4 8-4V8", "M12 12v8"],
  invoices: ["M6 3h12v18l-3-2-3 2-3-2-3 2z", "M9 8h6", "M9 12h6"],
  register: ["M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z", "M9 9h6", "M9 13h4"],
  holds: ["M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z", "M12 8v5", "M12 16v.5"],
  settings: ["M4 7h10", "M18 7h2", "M4 17h2", "M10 17h10", "M16 5v4", "M8 15v4"],
  audit: ["M12 7v5l3 2", "M12 3a9 9 0 1 1-9 9", "M3 5v4h4"],
  board: ["M3 12h18", "M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18", "M12 3c3 3 3 15 0 18", "M12 3c-3 3-3 15 0 18"],
  desk: ["M4 10h16v10H4z", "M8 10V6h8v4", "M9 15h6"],
  day: ["M5 5h14v14H5z", "M8 3v4", "M16 3v4", "M5 9h14"],
  books: ["M5 4h10a4 4 0 0 1 4 4v12H8a3 3 0 0 0-3 3z", "M8 8h8", "M8 12h8"],
  dispatch: ["M3 7h11v8H3z", "M14 10h4l3 3v2h-7z", "M7 18a1.5 1.5 0 1 0 0.01 0", "M18 18a1.5 1.5 0 1 0 0.01 0"],
  leads: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M19 8v6", "M22 11h-6"],
  staff: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8", "M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"],
  stores: ["M3 10l9-7 9 7", "M5 10v10h14V10", "M10 20v-6h4v6"],
  leave: ["M5 5h14v14H5z", "M8 3v4", "M16 3v4", "M9 13l2 2 4-4"],
  payroll: ["M4 7h16v10H4z", "M8 12h8", "M12 7v10"],
  docs: ["M7 3h7l5 5v13H7z", "M14 3v5h5"],
  marketing: ["M4 19V9l8-5 8 5v10", "M9 19v-6h6v6"],
  follow: ["M4 6h16v10H8l-4 4z"],
  appoint: ["M5 5h14v14H5z", "M8 3v4", "M16 3v4", "M5 9h14", "M9 13h2", "M13 13h2"],
  refer: ["M8 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6", "M16 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6", "M10.5 10.5l5 5"],
  security: ["M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"],
  sop: ["M6 4h12v16H6z", "M9 8h6", "M9 12h6", "M9 16h4"],
  alerts: ["M12 4l8 14H4z", "M12 10v4", "M12 16v.5"],
  radar: ["M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0", "M12 12l5-3", "M12 4v2"],
  hedge: ["M4 16l5-5 4 3 7-8"],
  queue: ["M5 7h14", "M5 12h14", "M5 17h10"],
  handover: ["M4 12h10", "M10 8l4 4-4 4", "M16 6h4v12h-4"],
  customers: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8"],
  expenses: ["M12 3v18", "M8 7h6a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h7"],
  vendors: ["M4 20V8l8-4 8 4v12", "M9 20v-6h6v6"],
  approvals: ["M5 12l4 4 10-10"],
  treasury: ["M4 10h16v10H4z", "M8 10V7h8v3", "M12 14v3"],
  police: ["M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z", "M9 12l2 2 4-4"],
  str: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h6"],
  overview: ["M4 19V9", "M10 19V5", "M16 19v-7", "M20 19H3"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  collapse: ["M15 6l-6 6 6 6"],
};

function Icon({ name, className = "h-5 w-5" }: { name: keyof typeof PATHS; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={name === "more" ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

function activeHref(path: string, links: NavLink[]): string | null {
  let best: string | null = null;
  for (const l of links) {
    const hit = l.href === "/app" ? path === "/app" : l.href !== "/" && (path === l.href || path.startsWith(`${l.href}/`));
    if (hit && (!best || l.href.length > best.length)) best = l.href;
  }
  if (!best && path.startsWith("/app/tickets")) return "/app";
  return best;
}

export function AppNav({ brandName, userName, roleLabel, homeHref, tabs, links, groups, logout, storeSwitcher, cta, collapsed, onCollapsed }: {
  brandName: string; userName: string; roleLabel: string; homeHref: string;
  tabs: NavLink[];
  links: NavLink[];
  groups: NavGroup[];
  logout: () => Promise<void>;
  storeSwitcher?: ReactNode;
  cta?: NavLink | null;
  collapsed: boolean;
  onCollapsed: (next: boolean) => void;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = activeHref(path, links);
  const inTabs = tabs.some((t) => t.href === active);
  const title = links.find((l) => l.href === active)?.label ?? brandName;
  const inner = path !== (active ?? homeHref) && path.startsWith("/app/");
  const side = collapsed ? "md:pl-[4.75rem]" : "md:pl-64";

  return (
    <>
      <aside className={`fixed inset-y-0 left-0 z-40 hidden border-r border-stone-200/80 bg-white md:flex md:flex-col print:hidden ${collapsed ? "w-[4.75rem]" : "w-64"}`}>
        <div className="flex h-14 items-center justify-between gap-2 border-b border-stone-100 px-3">
          <Link href={homeHref} className="truncate text-base font-bold text-amber-800">{collapsed ? brandName.slice(0, 1) : brandName}</Link>
          <button type="button" className="rounded-lg p-2 text-stone-500 hover:bg-stone-100" onClick={() => onCollapsed(!collapsed)} aria-label={collapsed ? "Expand menu" : "Collapse menu"}>
            <Icon name="collapse" className={`h-4 w-4 transition ${collapsed ? "rotate-180" : ""}`} />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
          {groups.map((g) => (
            <div key={g.id} className="mb-4">
              {!collapsed && <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{g.title}</p>}
              <ul className="space-y-0.5">
                {g.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} title={l.label} aria-current={l.href === active ? "page" : undefined}
                      className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm font-medium ${l.href === active ? "bg-amber-100 text-amber-950" : "text-stone-700 hover:bg-stone-100"}`}>
                      <Icon name={l.icon} />
                      {!collapsed && <span className="truncate">{l.label}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      <header className={`sticky top-0 z-30 hidden border-b border-stone-200/80 bg-white/95 backdrop-blur md:block print:hidden ${side}`}>
        <div className="flex h-14 items-center gap-3 px-4">
          <p className="min-w-0 flex-1 truncate text-sm font-semibold text-stone-800">{title}</p>
          {storeSwitcher}
          {cta && <Link href={cta.href} className="btn min-h-10 px-3 py-1.5 text-sm">{cta.href === "/app/tickets/new" ? "+ New Ticket" : cta.label}</Link>}
          <form action={logout} className="flex shrink-0 items-center gap-3 text-sm text-stone-600">
            <span className="text-right leading-tight">
              {userName}
              <span className="ml-2 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">{roleLabel}</span>
            </span>
            <button className="btn-ghost min-h-10">Sign out</button>
          </form>
        </div>
      </header>

      <header className="sticky top-0 z-30 border-b border-stone-200/80 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden print:hidden">
        <div className="flex h-12 items-center justify-between gap-2 px-3">
          {inner ? (
            <Link href={active ?? homeHref} className="-ml-1 flex h-11 min-w-0 items-center gap-1 pr-2 text-base font-semibold text-amber-800">
              <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
              <span className="truncate">{title === brandName ? "Back" : title}</span>
            </Link>
          ) : (
            <Link href={homeHref} className="truncate text-base font-bold text-amber-800">{brandName}</Link>
          )}
          <div className="min-w-0 shrink">{storeSwitcher}</div>
        </div>
      </header>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        <ul className="mx-auto flex max-w-lg">
          {tabs.map((t) => {
            const on = t.href === active && !open;
            return (
              <li key={t.href} className="flex-1">
                <Link href={t.href} onClick={() => setOpen(false)} aria-current={on ? "page" : undefined}
                  className={`flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${on ? "text-amber-800" : "text-stone-500"}`}>
                  {t.icon === "new"
                    ? <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-700 text-white"><Icon name="new" className="h-5 w-5" /></span>
                    : <Icon name={t.icon} />}
                  <span className="max-w-full truncate px-1">{t.label}</span>
                </Link>
              </li>
            );
          })}
          <li className="flex-1">
            <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="more-menu"
              className={`flex h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${open || !inTabs ? "text-amber-800" : "text-stone-500"}`}>
              <Icon name={open ? "close" : "more"} />
              <span>{open ? "Close" : "More"}</span>
            </button>
          </li>
        </ul>
      </nav>

      {open && (
        <div className="fixed inset-0 z-30 md:hidden print:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-stone-900/40" onClick={() => setOpen(false)} />
          <div id="more-menu" className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-white px-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] pt-3 shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-stone-300" />
            {groups.map((g) => (
              <section key={g.id} className="mb-4">
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-400">{g.title}</h2>
                <ul className="grid grid-cols-3 gap-2">
                  {g.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} onClick={() => setOpen(false)} aria-current={l.href === active ? "page" : undefined}
                        className={`flex h-20 flex-col items-center justify-center gap-1 rounded-xl border px-1 text-center text-xs font-medium leading-tight ${l.href === active ? "border-amber-300 bg-amber-50 text-amber-900" : "border-stone-200 text-stone-700 active:bg-stone-100"}`}>
                        <Icon name={l.icon} />
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <form action={logout} className="mt-2 flex items-center justify-between gap-3 border-t border-stone-200 pt-3">
              <span className="min-w-0 text-sm">
                <span className="block truncate font-semibold">{userName}</span>
                <span className="block text-xs text-stone-500">{roleLabel}</span>
              </span>
              <button className="btn-ghost shrink-0">Sign out</button>
            </form>
          </div>
        </div>
      )}

    </>
  );
}
