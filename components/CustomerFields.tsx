/** The customer fields shared by the new-ticket form and the edit form on a draft ticket. */
export function CustomerFields({ values = {} }: { values?: Record<string, string | null | undefined> }) {
  const v = (k: string, fallback = "") => values[k] ?? fallback;
  return (
    <>
      <div>
        <label className="label" htmlFor="customer_name">Customer name</label>
        <input className="input" id="customer_name" name="customer_name" required minLength={2} maxLength={80} defaultValue={v("customer_name")} />
      </div>
      <div>
        <label className="label" htmlFor="phone">Phone</label>
        <input className="input" id="phone" name="phone" type="tel" inputMode="tel" required placeholder="98XXXXXXXX" defaultValue={v("phone")} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="source">How they found us</label>
          <select className="input" id="source" name="source" defaultValue={v("source", "walk-in")}>
            <option value="walk-in">Walk-in</option><option value="whatsapp">WhatsApp</option>
            <option value="google">Google</option><option value="referral">Referral</option>
            <option value="instagram">Instagram</option><option value="other">Other</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="visit_type">Visit</label>
          <select className="input" id="visit_type" name="visit_type" defaultValue={v("visit_type", "shop")}>
            <option value="shop">At the shop</option><option value="doorstep">Doorstep</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="address">Address (needed for doorstep)</label>
        <textarea className="input" id="address" name="address" rows={2} maxLength={300} defaultValue={v("address")} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="pincode">PIN code</label>
          <input className="input" id="pincode" name="pincode" inputMode="numeric" maxLength={6} defaultValue={v("pincode")} />
        </div>
        <div>
          <label className="label" htmlFor="sell_reason">Why they are selling</label>
          <select className="input" id="sell_reason" name="sell_reason" defaultValue={v("sell_reason")}>
            <option value="">Not said</option>
            <option value="need_cash">Needs the cash</option>
            <option value="exchange">Wants new jewellery</option>
            <option value="broken">Broken or unused</option>
            <option value="gift">Gift they do not want</option>
            <option value="other">Other</option>
          </select>
        </div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="marketing_consent" className="mt-1 size-4" defaultChecked={v("marketing_consent") === "on"} />
        <span>The customer agrees to messages about rates and offers. Leave this unticked if they only want this sale recorded.</span>
      </label>
      <input type="hidden" name="utm_source" value={v("utm_source")} />
      <input type="hidden" name="utm_medium" value={v("utm_medium")} />
      <input type="hidden" name="utm_campaign" value={v("utm_campaign")} />
    </>
  );
}
