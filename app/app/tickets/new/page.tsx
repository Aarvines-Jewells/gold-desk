import { NewTicketForm } from "@/components/NewTicketForm";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";

export default async function NewTicket() {
  await requireUser(CAN_WRITE_TICKETS);
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="mb-4 text-xl font-bold">New ticket</h1>
      <NewTicketForm />
    </div>
  );
}
