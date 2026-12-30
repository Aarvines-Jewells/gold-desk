"use client";

import { useState, type ReactNode } from "react";
import { AppNav } from "@/components/AppNav";
import type { NavGroup, NavLink } from "@/lib/nav";

export function AppShell({
  brandName, userName, roleLabel, homeHref, tabs, links, groups, logout, storeSwitcher, cta, children,
}: {
  brandName: string; userName: string; roleLabel: string; homeHref: string;
  tabs: NavLink[]; links: NavLink[]; groups: NavGroup[];
  logout: () => Promise<void>;
  storeSwitcher?: ReactNode;
  cta?: NavLink | null;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div className="min-h-screen bg-[#faf9f6]">
      <AppNav
        brandName={brandName} userName={userName} roleLabel={roleLabel} homeHref={homeHref}
        tabs={tabs} links={links} groups={groups} logout={logout} storeSwitcher={storeSwitcher} cta={cta}
        collapsed={collapsed} onCollapsed={setCollapsed}
      />
      <main className={`mx-auto min-w-0 max-w-6xl px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-5 md:pb-10 ${collapsed ? "md:pl-[5.5rem]" : "md:pl-[17.5rem]"}`}>
        {children}
      </main>
    </div>
  );
}
