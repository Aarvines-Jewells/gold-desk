/** Money and tax rules for lots and invoices. Pure functions, so they can be tested without a database. */

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const isGstin = (s: string) => GSTIN.test(s);

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type Tax = { taxable: number; cgst: number; sgst: number; igst: number; gst: number; total: number };

/**
 * GST on a taxable value. Seller and buyer in the same state (first two digits of the GSTIN) split the tax
 * into CGST and SGST; different states pay IGST. A buyer with no GSTIN is treated as local.
 */
export function gstOn(taxable: number, ratePercent: number, sellerGstin: string, buyerGstin: string): Tax {
  const gst = round2((taxable * ratePercent) / 100);
  const inter = buyerGstin !== "" && buyerGstin.slice(0, 2) !== sellerGstin.slice(0, 2);
  const half = round2(gst / 2);
  return {
    taxable: round2(taxable),
    cgst: inter ? 0 : half,
    sgst: inter ? 0 : round2(gst - half),
    igst: inter ? gst : 0,
    gst,
    total: round2(taxable + gst),
  };
}

/**
 * An exchange: GST is charged on the full value of the new piece, and the old gold is taken off afterwards.
 * The credit can never be more than the invoice total or more than what the shop still owes on the ticket.
 */
export function exchangeBill(tax: Tax, owedOnTicket: number): { credit: number; payable: number } {
  const credit = Math.max(0, Math.min(owedOnTicket, Math.floor(tax.total)));
  return { credit, payable: round2(tax.total - credit) };
}

/** April to March financial year an IST date falls in, as "26-27". */
export function financialYear(isoDate: string): string {
  const y = Number(isoDate.slice(0, 4)), m = Number(isoDate.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${String(start % 100).padStart(2, "0")}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export const invoiceNumber = (prefix: string, fy: string, seq: number) => `${prefix}/${fy}/${String(seq).padStart(4, "0")}`;

export type LotMoney = { saleValue: number; charges: number; otherCosts: number };
export type LotShare = { ticketId: number; fine: number; payout: number };
export type TicketPnl = { ticketId: number; proceeds: number; costs: number; payout: number; pnl: number };

/**
 * Splits what the refiner paid (before GST, which is passed on) and the lot's costs across its tickets
 * by each ticket's share of the pure gold sent.
 */
export function allocate(lot: LotMoney, shares: LotShare[]): TicketPnl[] {
  const fine = shares.reduce((s, t) => s + t.fine, 0);
  const costs = lot.charges + lot.otherCosts;
  return shares.map((t) => {
    const part = fine > 0 ? t.fine / fine : 0;
    const proceeds = round2(lot.saleValue * part), c = round2(costs * part);
    return { ticketId: t.ticketId, proceeds, costs: c, payout: t.payout, pnl: round2(proceeds - c - t.payout) };
  });
}

export const DISPUTE_TYPES = { disputed_result: "Customer disputes the melt result", refused_after_melt: "Customer refused the final payout" } as const;
export const RESOLUTIONS = {
  upheld: "Melt result stands",
  renegotiated: "New figures agreed",
  returned: "Melted gold returned to the customer",
} as const;
export const COST_BEARERS = { customer: "Customer", shop: "Shop", split: "Shared" } as const;
export const STR_DECISIONS = { watch: "Keep watching", reported: "Reported", cleared: "Looked at, nothing wrong" } as const;
