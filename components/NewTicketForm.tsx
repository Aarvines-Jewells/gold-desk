"use client";

import { useActionState } from "react";
import { createTicket } from "@/app/actions";
import { CustomerFields } from "./CustomerFields";

export function NewTicketForm({ defaults = {} }: { defaults?: Record<string, string> }) {
  const [state, action, pending] = useActionState(createTicket, null);
  return (
    <>
      {state?.error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      {/* The key makes the fields pick up the values handed back after a rejected submit. */}
      <form action={action} className="card space-y-4" key={JSON.stringify(state?.values ?? defaults)}>
        <CustomerFields values={state?.values ?? defaults} />
        <button className="btn w-full" disabled={pending} aria-busy={pending}>{pending ? "Creating…" : "Create ticket"}</button>
      </form>
    </>
  );
}
