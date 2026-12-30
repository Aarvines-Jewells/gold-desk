import Link from "next/link";
import { JOURNEY_STEPS, type JourneyState } from "@/lib/ticket-journey";

export function TicketStepper({ journey }: { journey: JourneyState }) {
  return (
    <section className="card mb-4" aria-label="Ticket progress">
      <ol className="grid grid-cols-5 gap-1 sm:gap-2">
        {JOURNEY_STEPS.map((step) => {
          const done = journey.completed.includes(step.n);
          const active = journey.current === step.n && !journey.closed;
          return (
            <li key={step.id} className="min-w-0 text-center">
              <span
                className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                  done ? "bg-emerald-600 text-white" : active ? "bg-amber-700 text-white" : "bg-stone-200 text-stone-600"
                }`}
                aria-current={active ? "step" : undefined}
              >
                {done ? "✓" : step.n}
              </span>
              <span className={`mt-1 block text-[10px] font-medium leading-tight sm:text-xs ${active ? "text-amber-900" : "text-stone-500"}`}>
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
      {journey.nextAction && (
        <p className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <span><span className="font-semibold">Next:</span> {journey.nextAction.label}</span>
          <Link href={journey.nextAction.href} className="btn min-h-10 px-3 py-1.5 text-sm">Continue</Link>
        </p>
      )}
      {journey.closed && (
        <p className="mt-3 rounded-xl bg-stone-100 px-3 py-2 text-sm text-stone-600">This ticket is closed. No further counter action is needed.</p>
      )}
    </section>
  );
}
