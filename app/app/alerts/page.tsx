import { refreshOpsAlerts } from "@/app/hq";
import { AlertBanners } from "@/components/AlertBanners";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";
import { listAlerts, refreshAlerts } from "@/lib/alerts";
import { viewStoreId } from "@/lib/scope";

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const user = await requireUser(["owner", "manager", "area_manager", "compliance", "treasury"]);
  await refreshAlerts();
  const { saved } = await searchParams;
  const alerts = await listAlerts(await viewStoreId(user));
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Ops alerts</h1>
      <p className="mb-4 text-sm text-stone-600">Stale rates, scale and XRF dates, cash float, negative books, melt loss and unhedged gold.</p>
      <Notice saved={saved} />
      <form action={refreshOpsAlerts} className="mb-4"><SubmitButton className="btn-ghost" pendingText="Checking…">Refresh now</SubmitButton></form>
      <AlertBanners alerts={alerts} />
      {alerts.length === 0 && <p className="card text-sm text-stone-500">No alerts today.</p>}
    </>
  );
}
