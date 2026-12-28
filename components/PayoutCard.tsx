import { reversePayment } from "@/app/compliance";
import type { Payment, Ticket } from "@/lib/data";
import { inr, when } from "@/lib/format";
import { PAY_MODES, mask } from "@/lib/rules";
import { PayForm } from "./PayForm";
import { SubmitButton } from "./SubmitButton";

/** What has been paid on a signed ticket, what is left, and the form to record the next payment. */
export function PayoutCard({
  ticket, payments, kycName, cashRoom, cashLimit, cashTotal, pmlaCash, canPay, isOwner,
}: {
  ticket: Ticket; payments: Payment[];
  /** The name on the customer's ID, or null while KYC is not complete. */
  kycName: string | null;
  cashRoom: number; cashLimit: number; cashTotal: number; pmlaCash: number; canPay: boolean; isOwner: boolean;
}) {
  const total = ticket.total ?? 0;
  const remaining = total - ticket.paid;
  const to = (p: Payment) =>
    p.mode === "cash" ? "" : p.upi_id ? p.upi_id : `${p.holder_name}, account ${mask(p.account_no)}, ${p.ifsc}`;
  return (
    <section className="card mb-4" id="payout">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Payout</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${remaining === 0 ? "bg-green-100 text-green-900" : "bg-amber-100 text-amber-900"}`}>
          {remaining === 0 ? "Paid in full" : ticket.paid > 0 ? "Part paid" : "Payment due"}
        </span>
      </div>
      <p className="mb-3 text-sm">
        To pay {inr(total)} · paid {inr(ticket.paid)} · <span className="font-semibold">left to pay {inr(remaining)}</span>
      </p>
      {payments.length > 0 && (
        <ul className="mb-3 space-y-2 text-sm">
          {payments.map((p) => (
            <li key={p.id} className={`rounded-lg border border-stone-200 p-3 ${p.reversed_at ? "text-stone-500" : ""}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className={`font-semibold ${p.reversed_at ? "line-through" : ""}`}>{inr(p.amount)} by {PAY_MODES[p.mode]}</span>
                <span className="text-xs text-stone-500">{when(p.paid_at)} · {p.paid_by_name}</span>
              </div>
              {p.mode === "exchange" ? <p className="break-words">Set against new jewellery on invoice {p.utr}</p> : p.mode !== "cash" && <p className="break-words">To {to(p)} · ref {p.utr}{p.penny_status ? ` · penny-drop ${p.penny_status}` : ""}{p.payout_provider ? ` · ${p.payout_provider}` : ""}</p>}
              {p.exception_reason && <p className="text-amber-900">Owner allowed an account in another name: {p.exception_reason}</p>}
              {p.reversed_at && <p>Reversed {when(p.reversed_at)}: {p.reverse_reason}</p>}
              {isOwner && !p.reversed_at && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-stone-600">Reverse this payment</summary>
                  <form action={reversePayment} className="mt-2 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="ticket_id" value={ticket.id} />
                    <input type="hidden" name="payment_id" value={p.id} />
                    <div className="min-w-48 flex-1">
                      <label className="label" htmlFor={`rr${p.id}`}>Reason</label>
                      <input className="input" id={`rr${p.id}`} name="reverse_reason" required minLength={5} maxLength={200} placeholder="Transfer failed and the money came back" />
                    </div>
                    <SubmitButton className="btn-ghost" pendingText="Saving…">Mark as reversed</SubmitButton>
                  </form>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {cashTotal >= pmlaCash && (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          Total cash paid to this customer has reached {inr(cashTotal)}, at or above the reporting threshold of {inr(pmlaCash)}. Tell your CA.
        </p>
      )}
      {remaining > 0 && canPay && (
        kycName === null ? (
          <p className="text-sm text-red-800">Complete the customer&apos;s KYC above before paying.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-stone-600">
              {cashRoom > 0
                ? `Cash still allowed for this customer today: ${inr(cashRoom)} of ${inr(cashLimit)}. Anything more goes by UPI or bank transfer.`
                : `No cash can be paid to this customer today: the limit of ${inr(cashLimit)} a day is used up. Pay by UPI or bank transfer.`}
            </p>
            <PayForm ticketId={ticket.id} remaining={remaining} cashRoom={cashRoom} legalName={kycName} isOwner={isOwner} />
          </>
        )
      )}
    </section>
  );
}
