"use client";

import { useActionState, useState } from "react";
import { recordPayment } from "@/app/compliance";
import { MANUAL_MODES, PAY_MODES, type PayMode } from "@/lib/rules";

/** Records one payment against a signed ticket. Cash is only offered while the customer's daily cash limit has room. */
export function PayForm({
  ticketId, remaining, cashRoom, legalName, isOwner,
}: { ticketId: number; remaining: number; cashRoom: number; legalName: string; isOwner: boolean }) {
  const [state, action, pending] = useActionState(recordPayment, null);
  const v = state?.values ?? {};
  const modes = ([...MANUAL_MODES] as PayMode[]).filter((m) => m !== "cash" || cashRoom > 0);
  const [mode, setMode] = useState<PayMode>((v.mode as PayMode) || (remaining <= cashRoom ? "cash" : "upi"));
  const bank = mode === "imps" || mode === "neft" || mode === "rtgs";
  const inr = (n: number) => "Rs " + n.toLocaleString("en-IN");
  return (
    <>
      {state?.error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{state.error}</p>}
      <form action={action} className="grid gap-3 sm:grid-cols-2" key={JSON.stringify(v)}>
        <input type="hidden" name="ticket_id" value={ticketId} />
        <div>
          <label className="label" htmlFor="mode">Paid by</label>
          <select className="input" id="mode" name="mode" value={mode} onChange={(e) => setMode(e.target.value as PayMode)}>
            {modes.map((m) => <option key={m} value={m}>{PAY_MODES[m]}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="amount">Amount (Rs)</label>
          <input className="input" id="amount" name="amount" type="number" inputMode="numeric" step="1" min="1" required
            max={mode === "cash" ? Math.min(remaining, cashRoom) : remaining}
            defaultValue={v.amount || (mode === "cash" ? Math.min(remaining, cashRoom) : remaining)} key={mode} />
          {mode === "cash" && <p className="mt-1 text-xs text-stone-500">At most {inr(Math.min(remaining, cashRoom))} in cash for this customer today.</p>}
        </div>
        {mode !== "cash" && (
          <>
            <div className="sm:col-span-2">
              <label className="label" htmlFor="holder_name">Account holder, as the bank or UPI app shows it</label>
              <input className="input" id="holder_name" name="holder_name" required minLength={3} maxLength={80} defaultValue={v.holder_name} />
              <p className="mt-1 text-xs text-stone-500">Payouts go only to the customer&apos;s own account: {legalName}.</p>
            </div>
            {bank ? (
              <>
                <div>
                  <label className="label" htmlFor="account_no">Account number</label>
                  <input className="input" id="account_no" name="account_no" inputMode="numeric" required pattern="[0-9]{9,18}" autoComplete="off" />
                </div>
                <div>
                  <label className="label" htmlFor="account_no2">Account number again</label>
                  <input className="input" id="account_no2" name="account_no2" inputMode="numeric" required pattern="[0-9]{9,18}" autoComplete="off" onPaste={(e) => e.preventDefault()} />
                </div>
                <div>
                  <label className="label" htmlFor="ifsc">IFSC</label>
                  <input className="input uppercase" id="ifsc" name="ifsc" required maxLength={11} autoCapitalize="characters" placeholder="HDFC0001234" defaultValue={v.ifsc} />
                </div>
              </>
            ) : (
              <div>
                <label className="label" htmlFor="upi_id">UPI ID</label>
                <input className="input" id="upi_id" name="upi_id" required maxLength={130} autoCapitalize="none" placeholder="name@bank" defaultValue={v.upi_id} />
              </div>
            )}
            <div>
              <label className="label" htmlFor="utr">Bank reference (UTR) of the transfer</label>
              <input className="input uppercase" id="utr" name="utr" minLength={6} maxLength={30} autoCapitalize="characters" autoComplete="off" defaultValue={v.utr} />
              <p className="mt-1 text-xs text-stone-500">Leave blank if you send the money through the bank API; the UTR is captured automatically.</p>
            </div>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="name_checked" required className="mt-1 size-4" />
              <span>I checked the account holder&apos;s name shown by the bank or UPI app before sending the money.</span>
            </label>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="live_payout" className="mt-1 size-4" />
              <span>Send this payout through the bank API (test mode if keys are not set) and capture the UTR.</span>
            </label>
            {isOwner && (
              <div className="sm:col-span-2">
                <label className="label" htmlFor="exception_reason">Owner only: reason for paying an account in another name (leave blank normally)</label>
                <input className="input" id="exception_reason" name="exception_reason" maxLength={300} placeholder="Joint account with spouse, seen on passbook" defaultValue={v.exception_reason} />
              </div>
            )}
          </>
        )}
        <div className="sm:col-span-2">
          <button className="btn" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Record payment"}</button>
        </div>
      </form>
    </>
  );
}
