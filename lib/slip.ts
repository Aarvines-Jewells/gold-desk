import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import type { Brand, Item, Kyc, Payment, Snapshot, Ticket } from "./data";
import { inr, inr2, when } from "./format";
import { fineGrams, hasSlabs, slabIndex, slabLabel } from "./pricing";
import { GOLD_SOURCES } from "./compliance-rules";
import { ID_TYPES, PAY_MODES, mask } from "./rules";

const TESTED = { xrf: "XRF", hallmark: "hallmark", touchstone: "touchstone" } as const;

// The built-in PDF fonts only cover Latin-1; anything else would make pdf-lib throw.
const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export async function buildSlip(
  ticket: Ticket, items: Item[], brand: Brand, verifyUrl: string, kyc: Kyc | null, payments: Payment[],
  /** The published rates the ticket was priced on. */
  snap: Snapshot | null = null,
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
  text(melted ? "PURCHASE VOUCHER - OLD GOLD, PAID ON MELT RESULT" : "PURCHASE VOUCHER - OLD GOLD", L, 12, bold); right(ticket.voucher_no ?? ticket.number, R, 12, bold); y -= 14;
  if (ticket.voucher_no) { right(`Ticket ${ticket.number}`, R, 9); y -= 6; }
  y -= 10;
  text(`Seller: ${kyc?.legal_name ?? ticket.customer_name}`, L); right(`Signed: ${ticket.signed_at ? when(ticket.signed_at) : ""}`, R); y -= 14;
  text(`Phone: ${ticket.phone}`, L); right(ticket.visit_type === "doorstep" ? "Doorstep visit" : "At the shop", R); y -= 14;
  if (kyc) {
    // The PAN is printed in full where the law asks for it to be quoted; other IDs show the last four characters.
    const quotePan = kyc.id_type === "pan" && (ticket.total ?? 0) > brand.panGate;
    text(`ID: ${ID_TYPES[kyc.id_type]} ${quotePan ? kyc.id_number : mask(kyc.id_number)}`, L); y -= 14;
    if (kyc.id_type === "form60" && (ticket.total ?? 0) > brand.panGate) {
      text("No PAN quoted. The seller's signed Form 97 declaration must be kept with this voucher.", L, 9, bold); y -= 14;
    }
    text(`Address: ${kyc.address.replace(/\s+/g, " ").slice(0, 95)}`, L, 9); y -= 14;
  }
  if (ticket.gold_source) {
    const sourceLabel = ticket.gold_source && ticket.gold_source in GOLD_SOURCES ? GOLD_SOURCES[ticket.gold_source as keyof typeof GOLD_SOURCES] : ticket.gold_source;
    text(`Source of gold: ${sourceLabel}${ticket.gold_source_note ? ` (${ticket.gold_source_note})` : ""}`, L, 9); y -= 14;
  }
  const market = paid[0]?.calc?.marketRate;
  if (market) { text(`24K market rate used: ${inr2(market)} per gram${snap ? `, published ${when(snap.created_at)}` : ""}`, L); y -= 14; }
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
      text(`Paid in the ${q.bandKarat}K band. Tested by ${TESTED[it.purity_source]}.${it.huid ? ` HUID ${it.huid}.` : ""}`, cols.item, 8, font, grey); y -= 16;
    }
  };
  const fineOf = (list: Item[]) => fineGrams(list.map((it) => ({ netWeight: it.net_weight, purity: it.purity })));
  if (snap && hasSlabs(snap.config)) {
    const fineIn = fineOf(counted);
    text(`Bracket: ${fineIn.toFixed(3)} g of pure gold in this visit (${slabLabel(snap.config, slabIndex(snap.config, fineIn)).toLowerCase()}).`, L, 9); y -= 16;
  }
  if (melted) {
    text(`Estimate before melting, accepted ${ticket.estimate_at ? when(ticket.estimate_at) : ""}`, L, 10, bold); y -= 16;
    table(counted);
    rule(); y -= 13;
    text("Estimate", L, 10, bold); right(inr(ticket.estimate_total ?? 0), R, 10, bold); y -= 24;
    text("After melting", L, 10, bold); y -= 16;
  }
  table(paid);
  if (melted && fineOf(counted) > 0) {
    const before = fineOf(counted), after = fineOf(paid), change = ((after - before) / before) * 100;
    text(`Pure gold: ${before.toFixed(3)} g at the estimate, ${after.toFixed(3)} g after melting (${change <= 0 ? "melt loss" : "gain"} ${Math.abs(change).toFixed(2)}%).`, L, 9); y -= 12;
    if (ticket.variance_note) { text(`Melt loss reviewed and approved by the owner or a manager: ${ticket.variance_note.slice(0, 90)}`, L, 9); y -= 12; }
    y -= 4;
  }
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
  const signatures = [
    ...(ticket.estimate_signature ? [{ png: ticket.estimate_signature, label: `Signed for the estimate and melting${ticket.estimate_at ? `, ${when(ticket.estimate_at)}` : ""}` }] : []),
    ...(ticket.signature ? [{ png: ticket.signature, label: `${melted ? "Signed for the final payout" : "Customer signature"}${ticket.signed_at ? `, ${when(ticket.signed_at)}` : ""}` }] : []),
  ];
  for (const [i, s] of signatures.entries()) {
    const img = await pdf.embedPng(Buffer.from(s.png.split(",")[1], "base64"));
    page.drawImage(img, { x: L + i * 215, y: y - 60, width: 165, height: 55 });
  }
  const qr = await pdf.embedPng(await QRCode.toBuffer(verifyUrl, { margin: 1, width: 240 }));
  page.drawImage(qr, { x: R - 80, y: y - 70, width: 80, height: 80 });
  y -= 82;
  signatures.forEach((s, i) => text(s.label, L + i * 215, 7.5, font, grey));
  right("Scan to verify", R, 8); y -= 20;
  text("Purchase of old gold from an individual. This is a purchase voucher, not a tax invoice.", L, 8, font, grey);
  return pdf.save();
}
