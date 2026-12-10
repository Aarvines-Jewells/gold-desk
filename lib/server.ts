import "server-only";
import { redirect } from "next/navigation";
import { CAN_WRITE_TICKETS, requireUser, type Role } from "./auth";
import { getTicket, type Ticket } from "./data";
import { query, type Query } from "./db";

/** Sends the user back to a page with an error message shown at the top. */
export const fail = (path: string, message: string): never =>
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);

/** Adds a line to a ticket's history. */
export async function logEvent(q: Query, ticketId: number, userId: number, action: string, detail = "") {
  await q("insert into ticket_events (ticket_id, user_id, action, detail) values ($1,$2,$3,$4)", [ticketId, userId, action, detail.slice(0, 300)]);
}

/** Adds a line to the business-wide audit log. */
export async function audit(userId: number | null, action: string, detail = "", q: Query = query) {
  await q("insert into audit_log (user_id, action, detail) values ($1,$2,$3)", [userId, action, detail.slice(0, 500)]);
}

/** Loads the ticket a form is about, and checks the user's role and the ticket's state. */
export async function openTicket(form: FormData, allowed: Ticket["status"][] = ["draft"], roles: Role[] = CAN_WRITE_TICKETS) {
  const user = await requireUser(roles);
  const id = Number(form.get("ticket_id"));
  const ticket = Number.isInteger(id) ? await getTicket(user, id) : null;
  if (!ticket) redirect("/app");
  const path = `/app/tickets/${id}`;
  if (!allowed.includes(ticket.status)) fail(path, "This ticket has moved on. Check its current state below.");
  return { user, ticket, path };
}

export const rupees = (n: number) => "Rs " + n.toLocaleString("en-IN");
