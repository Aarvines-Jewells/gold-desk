import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import type { Brand, Item, Kyc, Payment, Ticket } from "./data";
import { inr, inr2, when } from "./format";
import { describeRule } from "./pricing";
import { ID_TYPES, PAY_MODES, mask } from "./rules";

// The built-in PDF fonts only cover Latin-1; anything else would make pdf-lib throw.
const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export async function buildSlip(
  ticket: Ticket, items: Item[], brand: Brand, verifyUrl: string, kyc: Kyc | null, payments: Payment[],
  /** The ticket was priced on rates that pay by bracket of pure gold. */
  snapHasSlabs = false,
): Promise<Uint8Array> {
  const melted = ticket.estimate_at !== null;
  const counted = items.filter((it) => it.stage === "quote");
  // What the customer is paid on: the melt result when the items were melted, else the counter quote.
  const paid = melted ? items.filter((it) => it.stage === "melt") : counted;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${brand.brandName} purchase voucher ${ticket.number}`);
  const page = pdf.addPage([595, 842]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const grey = rgb(0.4, 0.4, 0.4);
  const L = 40, R = 555;
  let y = 800;
  const text = (s: string, x: number, size = 10, f: PDFFont = font, color = rgb(0, 0, 0)) =>
    page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, x: number, size = 10, f: PDFFont = font) =>
    page.drawText(safe(s), { x: x - f.widthOfTextAtSize(safe(s), size), y, size, font: f });
  const rule = () => page.drawLine({ start: { x: L, y: y + 4 }, end: { x: R, y: y + 4 }, thickness: 0.5, color: grey });

  text(brand.brandName, L, 20, bold); y -= 16;
  text(brand.legalName, L, 10, font, grey); y -= 13;
  if (brand.address) { text(brand.address, L, 9, font, grey); y -= 12; }
  if (brand.phone) { text(`Phone: ${brand.phone}`, L, 9, font, grey); y -= 12; }
  const tax = [brand.gstin && `GSTIN ${brand.gstin}`, brand.pan && `PAN ${brand.pan}`].filter(Boolean).join("   ");
  if (tax) { text(tax, L, 9, font, grey); y -= 12; }
  y -= 10;
  text(melted ? "PURCHASE VOUCHER - OLD GOLD, PAID ON MELT RESULT" : "PURCHASE VOUCHER - OLD GOLD", L, 12, bold); right(ticket.number, R, 12, bold); y -= 20;
  text(`Seller: ${kyc?.legal_name ?? ticket.customer_name}`, L); right(`Signed: ${ticket.signed_at ? when(ticket.signed_at) : ""}`, R); y -= 14;
  text(`Phone: ${ticket.phone}`, L); right(ticket.visit_type === "doorstep" ? "Doorstep visit" : "At the shop", R); y -= 14;
  if (kyc) {
    // The PAN is printed in full where the law asks for it to be quoted; other IDs show the last four characters.
    const quotePan = kyc.id_type === "pan" && (ticket.total ?? 0) > brand.panGate;
    text(`ID: ${ID_TYPES[kyc.id_type]} ${quotePan ? kyc.id_number : mask(kyc.id_number)}`, L); y -= 14;
    text(`Address: ${kyc.address.replace(/\s+/g, " ").slice(0, 95)}`, L, 9); y -= 14;
  }
  const market = paid[0]?.calc?.marketRate;
  if (market) { text(`24K market rate used: ${inr2(market)} per gram`, L); y -= 14; }
  y -= 8;

  const cols = { item: L, gross: 250, stone: 300, net: 350, purity: 400, rate: 480, pay: R };
  const table = (rows: Item[]) => {
    rule(); y -= 10;
    text("Item", cols.item, 9, bold); right("Gross g", cols.gross, 9, bold); right("Stones g", cols.stone, 9, bold);
    right("Net g", cols.net, 9, bold); right("Purity %", cols.purity, 9, bold); right("Rate / g", cols.rate, 9, bold);
    right("Amount", cols.pay, 9, bold); y -= 8; rule(); y -= 12;
    for (const it of rows) {
      const q = it.calc!;
      text(it.description.slice(0, 34), cols.item);
      right(it.gross_weight.toFixed(2), cols.gross); right(it.deduct_weight.toFixed(2), cols.stone);
      right(it.net_weight.toFixed(2), cols.net); right(it.purity.toFixed(2), cols.purity);
      right(inr2(q.ratePerGram), cols.rate); right(inr(it.payout!), cols.pay, 10, bold); y -= 12;
      text(`Paid as ${q.bandKarat}K: ${describeRule(q.rule)}. Tested by ${it.purity_source}.`, cols.item, 8, font, grey); y -= 16;
    }
  };
  // With brackets, every item on a ticket is paid at the same share of gold value.
  const share = [...counted, ...paid].find((it) => it.calc?.rule.mode === "percent")?.calc?.rule.value;
  if (snapHasSlabs && share !== undefined) {
    const fineIn = counted.reduce((s, it) => s + (it.net_weight * it.purity) / 100, 0);
    text(`Bracket: ${fineIn.toFixed(3)} g of pure gold in this visit, paid at ${share}% of gold value.`, L, 9); y -= 16;
  }
  if (melted) {
    text(`Estimate before melting, accepted ${ticket.estimate_at ? when(ticket.estimate_at) : ""}`, L, 10, bold); y -= 16;
    table(counted);
    rule(); y -= 13;
    text("Estimate", L, 10, bold); right(inr(ticket.estimate_total ?? 0), R, 10, bold); y -= 24;
    text("After melting", L, 10, bold); y -= 16;
  }
  table(paid);
  rule(); y -= 14;
  text(melted ? "FINAL PAYOUT" : "TOTAL PAYOUT", L, 12, bold); right(inr(ticket.total ?? 0), R, 14, bold); y -= 16;
  const live = payments.filter((p) => !p.reversed_at);
  const paidSoFar = live.reduce((s, p) => s + p.amount, 0);
  if (live.length === 0) { text("Payment: not yet paid.", L, 9, font, grey); y -= 12; }
  for (const p of live.slice(0, 5)) {
    const to = p.mode === "cash" ? "" : p.upi_id ? ` to ${p.upi_id}` : ` to account ${mask(p.account_no)} (${p.ifsc})`;
    text(`Paid ${inr(p.amount)} by ${PAY_MODES[p.mode]}${to}${p.utr ? `, ref ${p.utr}` : ""} on ${when(p.paid_at)}`, L, 9); y -= 12;
  }
  if (live.length > 0 && paidSoFar < (ticket.total ?? 0)) { text(`Still to pay: ${inr((ticket.total ?? 0) - paidSoFar)}`, L, 9, bold); y -= 12; }
  y -= 14;

  text("Declaration", L, 10, bold); y -= 13;
  for (const line of [
    "I am 18 or older and the lawful owner of the items listed. They are not stolen or pledged.",
    melted
      ? "I agreed to the items being melted. I have seen the weight and purity after melting and accept the final payout."
      : "I accept the weights, purity and payout shown on this slip.",
  ]) { text(line, L, 9); y -= 12; }
  y -= 6;
  if (ticket.signature) {
    const img = await pdf.embedPng(Buffer.from(ticket.signature.split(",")[1], "base64"));
    page.drawImage(img, { x: L, y: y - 60, width: 180, height: 60 });
  }
  const qr = await pdf.embedPng(await QRCode.toBuffer(verifyUrl, { margin: 1, width: 240 }));
  page.drawImage(qr, { x: R - 80, y: y - 70, width: 80, height: 80 });
  y -= 82;
  text("Customer signature", L, 8, font, grey); right("Scan to verify this slip", R, 8); y -= 20;
  text("Purchase of old gold from an individual. This is a purchase voucher, not a tax invoice.", L, 8, font, grey);
  return pdf.save();
}
