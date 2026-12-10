import Link from "next/link";
import { ReconcileForm } from "@/components/ReconcileForm";
import { requireUser } from "@/lib/auth";
import { readFilters } from "@/lib/report-files";

export default async function ReconcilePage() {
  await requireUser(["owner", "manager", "accountant"]);
  const f = readFilters({});
  return (
    <>
      <h1 className="mb-1 text-xl font-bold">Check payouts against the bank statement</h1>
      <p className="mb-4 text-sm text-stone-600">
        Download the account statement from your bank as CSV or text and choose it here. Each UPI and bank payout is looked up by its reference number and amount.
        The statement is read once and not stored. <Link className="text-amber-800 underline" href="/app/reports">Back to reports</Link>
      </p>
      <ReconcileForm from={f.from} to={f.to} />
    </>
  );
}
