import { NewTicketForm } from "@/components/NewTicketForm";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";

export default async function NewTicket({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireUser(CAN_WRITE_TICKETS);
  const sp = await searchParams;
  const defaults = {
    utm_source: sp.utm_source ?? "",
    utm_medium: sp.utm_medium ?? "",
    utm_campaign: sp.utm_campaign ?? "",
    source: sp.utm_source === "google" ? "google" : sp.utm_source === "instagram" ? "instagram" : "walk-in",
  };
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="mb-4 text-xl font-bold">New ticket</h1>
      <NewTicketForm defaults={defaults} />
    </div>
  );
}
