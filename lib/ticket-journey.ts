/** Five-step ticket journey for the counter. Pure: no database. */

export const JOURNEY_STEPS = [
  { n: 1, id: "kyc", label: "Customer & KYC" },
  { n: 2, id: "quote", label: "XRF & Quote" },
  { n: 3, id: "melt", label: "Consent & Melt" },
  { n: 4, id: "pay", label: "Sign & Pay" },
  { n: 5, id: "custody", label: "Slip & Custody" },
] as const;

export type JourneyStep = (typeof JOURNEY_STEPS)[number]["n"];

export type JourneyInput = {
  status: "draft" | "melting" | "signed" | "declined" | "void" | "new";
  kycDone: boolean;
  itemCount: number;
  estimateAccepted: boolean;
  meltCount: number;
  paid: number;
  total: number | null;
  ticketId?: number;
};

export type JourneyState = {
  current: JourneyStep;
  completed: JourneyStep[];
  nextAction: { label: string; href: string } | null;
  closed: boolean;
};

function ticketHref(id: number | undefined, hash: string): string {
  return id ? `/app/tickets/${id}${hash}` : "/app/tickets/new";
}

export function ticketJourney(input: JourneyInput): JourneyState {
  const paidInFull = input.status === "signed" && input.total !== null && input.paid >= input.total;
  const closed = input.status === "declined" || input.status === "void";

  if (input.status === "new") {
    return {
      current: 1,
      completed: [],
      nextAction: { label: "Save the customer and open the ticket", href: "/app/tickets/new" },
      closed: false,
    };
  }

  if (closed) {
    const current: JourneyStep = input.estimateAccepted ? 3 : input.kycDone ? 2 : 1;
    return { current, completed: [], nextAction: null, closed: true };
  }

  if (input.status === "signed" && paidInFull) {
    return {
      current: 5,
      completed: [1, 2, 3, 4, 5],
      nextAction: { label: "Open the purchase voucher", href: ticketHref(input.ticketId, "") + (input.ticketId ? "/slip" : "") },
      closed: false,
    };
  }

  if (input.status === "signed") {
    return {
      current: 4,
      completed: [1, 2, 3],
      nextAction: { label: "Record the payout", href: ticketHref(input.ticketId, "#payout") },
      closed: false,
    };
  }

  if (input.status === "melting" || input.estimateAccepted) {
    const meltDone = input.meltCount > 0;
    return {
      current: meltDone ? 4 : 3,
      completed: meltDone ? [1, 2, 3] : [1, 2],
      nextAction: meltDone
        ? { label: "Ask the customer to sign", href: ticketHref(input.ticketId, "#sign") }
        : { label: "Enter the melt result", href: ticketHref(input.ticketId, "#melt") },
      closed: false,
    };
  }

  if (!input.kycDone) {
    return {
      current: 1,
      completed: [],
      nextAction: { label: "Finish customer KYC", href: ticketHref(input.ticketId, "#kyc") },
      closed: false,
    };
  }

  if (input.itemCount === 0) {
    return {
      current: 2,
      completed: [1],
      nextAction: { label: "Weigh and test the first item", href: ticketHref(input.ticketId, "#items") },
      closed: false,
    };
  }

  return {
    current: 2,
    completed: [1],
    nextAction: { label: "Take consent and send for melt", href: ticketHref(input.ticketId, "#consent") },
    closed: false,
  };
}
