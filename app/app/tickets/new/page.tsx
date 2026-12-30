import { NewTicketForm } from "@/components/NewTicketForm";
import { TicketStepper } from "@/components/TicketStepper";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";
import { ticketJourney } from "@/lib/ticket-journey";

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
      <h1 className="page-title mb-4">New ticket</h1>
      <TicketStepper journey={ticketJourney({ status: "new", kycDone: false, itemCount: 0, estimateAccepted: false, meltCount: 0, paid: 0, total: null })} />
      <NewTicketForm defaults={defaults} />
    </div>
  );
}
