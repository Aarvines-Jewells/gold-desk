import { logout } from "@/app/actions";
import { AppShell } from "@/components/AppShell";
import { StoreSwitcher } from "@/components/StoreSwitcher";
import { MULTI_STORE, requireUser } from "@/lib/auth";
import { getBrand } from "@/lib/data";
import { navForRole } from "@/lib/nav";
import { ROLE_LABEL } from "@/lib/rbac";
import { storesForUser, viewStoreId } from "@/lib/scope";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const [brand, stores, view] = await Promise.all([getBrand(), storesForUser(user, user.role === "owner"), viewStoreId(user)]);
  const owner = user.role === "owner";
  const multi = MULTI_STORE.includes(user.role);
  const nav = navForRole(user.role);

  return (
    <AppShell
      brandName={brand.brandName}
      userName={user.name}
      roleLabel={ROLE_LABEL[user.role]}
      homeHref={nav.home}
      tabs={nav.tabs}
      links={nav.links}
      groups={nav.groups}
      logout={logout}
      storeSwitcher={<StoreSwitcher stores={stores.filter((s) => owner || multi || s.id === view)} current={view} owner={owner || multi} compact />}
      cta={nav.cta}
    >
      {children}
    </AppShell>
  );
}
