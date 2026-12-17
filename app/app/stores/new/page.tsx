import { launchStore } from "@/app/os";
import { Notice } from "@/components/Notice";
import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/lib/auth";

export default async function NewStorePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser(["owner"]);
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="mb-1 text-xl font-bold">Launch a store</h1>
      <p className="mb-4 text-sm text-stone-600">The new store can take tickets as soon as this is saved. Copy Gurugram&apos;s rates if you want a board today, then publish your own.</p>
      <Notice error={error} />
      <form action={launchStore} className="card space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="code">Code</label>
            <input className="input uppercase" id="code" name="code" required minLength={2} maxLength={6} placeholder="NOI" />
          </div>
          <div>
            <label className="label" htmlFor="voucher_prefix">Voucher prefix</label>
            <input className="input uppercase" id="voucher_prefix" name="voucher_prefix" defaultValue="PV" maxLength={6} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="name">Store name</label>
          <input className="input" id="name" name="name" required minLength={3} maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="legal_name">Legal name on vouchers</label>
          <input className="input" id="legal_name" name="legal_name" defaultValue="Aarvines Jewells Pvt Ltd" maxLength={120} />
        </div>
        <div>
          <label className="label" htmlFor="gstin">GSTIN (if this branch has its own)</label>
          <input className="input uppercase" id="gstin" name="gstin" maxLength={15} />
        </div>
        <div>
          <label className="label" htmlFor="address">Address</label>
          <textarea className="input" id="address" name="address" required minLength={10} rows={2} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div><label className="label" htmlFor="city">City</label><input className="input" id="city" name="city" /></div>
          <div><label className="label" htmlFor="state_code">State</label><input className="input" id="state_code" name="state_code" defaultValue="06" maxLength={2} /></div>
          <div><label className="label" htmlFor="pincode">PIN</label><input className="input" id="pincode" name="pincode" inputMode="numeric" maxLength={6} /></div>
        </div>
        <div><label className="label" htmlFor="phone">Phone</label><input className="input" id="phone" name="phone" inputMode="tel" /></div>
        <h2 className="pt-2 font-semibold">Scale and XRF</h2>
        <div><label className="label" htmlFor="scale_label">Scale</label><input className="input" id="scale_label" name="scale_label" required /></div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="scale_class">Class</label>
            <select className="input" id="scale_class" name="scale_class"><option value="II">II</option><option value="I">I</option></select>
          </div>
          <div><label className="label" htmlFor="certificate_no">Certificate</label><input className="input" id="certificate_no" name="certificate_no" required /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="verified_on">Verified on</label><input className="input" id="verified_on" name="verified_on" type="date" required /></div>
          <div><label className="label" htmlFor="valid_until">Valid until</label><input className="input" id="valid_until" name="valid_until" type="date" required /></div>
        </div>
        <div><label className="label" htmlFor="xrf_label">XRF machine</label><input className="input" id="xrf_label" name="xrf_label" required /></div>
        <h2 className="pt-2 font-semibold">First manager and cash</h2>
        <div><label className="label" htmlFor="staff_name">Manager name</label><input className="input" id="staff_name" name="staff_name" required /></div>
        <div><label className="label" htmlFor="staff_email">Manager email</label><input className="input" id="staff_email" name="staff_email" type="email" required /></div>
        <div><label className="label" htmlFor="staff_password">Temporary password</label><input className="input" id="staff_password" name="staff_password" type="text" required minLength={8} autoComplete="off" /></div>
        <div><label className="label" htmlFor="opening_cash">Opening cash in the drawer (Rs)</label><input className="input" id="opening_cash" name="opening_cash" inputMode="numeric" defaultValue="0" /></div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="copy_rates" defaultChecked className="mt-1 size-4" />
          <span>Start from Gurugram&apos;s latest payout rates. You can publish a different rate for this store later.</span>
        </label>
        <SubmitButton className="btn" pendingText="Launching…">Launch the store</SubmitButton>
      </form>
    </div>
  );
}
