import { createTicket } from "@/app/actions";
import { Notice } from "@/components/Notice";
import { CAN_WRITE_TICKETS, requireUser } from "@/lib/auth";

export default async function NewTicket({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireUser(CAN_WRITE_TICKETS);
  const { error } = await searchParams;
  return (
    <div className="mx-auto max-w-lg">
      <h1 className="mb-4 text-xl font-bold">New ticket</h1>
      <Notice error={error} />
      <form action={createTicket} className="card space-y-4">
        <div>
          <label className="label" htmlFor="customer_name">Customer name</label>
          <input className="input" id="customer_name" name="customer_name" required maxLength={80} />
        </div>
        <div>
          <label className="label" htmlFor="phone">Phone</label>
          <input className="input" id="phone" name="phone" type="tel" inputMode="tel" required placeholder="98XXXXXXXX" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="source">How they found us</label>
            <select className="input" id="source" name="source" defaultValue="walk-in">
              <option value="walk-in">Walk-in</option><option value="whatsapp">WhatsApp</option>
              <option value="google">Google</option><option value="referral">Referral</option>
              <option value="instagram">Instagram</option><option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="visit_type">Visit</label>
            <select className="input" id="visit_type" name="visit_type" defaultValue="shop">
              <option value="shop">At the shop</option><option value="doorstep">Doorstep</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="address">Address (needed for doorstep)</label>
          <textarea className="input" id="address" name="address" rows={2} maxLength={300} />
        </div>
        <button className="btn w-full">Create ticket</button>
      </form>
    </div>
  );
}
