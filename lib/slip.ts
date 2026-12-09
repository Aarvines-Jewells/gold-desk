import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import QRCode from "qrcode";
import type { Brand, Item, Ticket } from "./data";
import { inr, inr2, when } from "./format";
import { describeRule } from "./pricing";

// The built-in PDF fonts only cover Latin-1; anything else would make pdf-lib throw.
const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export async function buildSlip(ticket: Ticket, items: Item[], brand: Brand, verifyUrl: string): Promise<Uint8Array> {
  const melted = ticket.estimate_at !== null;
  const counted = items.filter((it) => it.stage === "quote");
  // What the customer is paid on: the melt result when the items were melted, else the counter quote.
  const paid = melted ? items.filter((it) => it.stage === "melt") : counted;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${brand.brandName} slip ${ticket.number}`);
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
  y -= 10;
  text(melted ? "GOLD PURCHASE - FINAL PAYOUT AFTER MELTING" : "GOLD PURCHASE QUOTE - ACCEPTED", L, 12, bold); right(ticket.number, R, 12, bold); y -= 20;
  text(`Customer: ${ticket.customer_name}`, L); right(`Signed: ${ticket.signed_at ? when(ticket.signed_at) : ""}`, R); y -= 14;
  text(`Phone: ${ticket.phone}`, L); right(ticket.visit_type === "doorstep" ? "Doorstep visit" : "At the shop", R); y -= 14;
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
  const cash = (ticket.total ?? 0) <= brand.cashLimit;
  text(cash ? `May be paid in cash (cash limit ${inr(brand.cashLimit)}).` : `Above the cash limit of ${inr(brand.cashLimit)}: paid by bank transfer only.`, L, 9, font, grey);
  y -= 26;

  text("Declaration", L, 10, bold); y -= 13;
  for (const line of [
    "I am the lawful owner of the items listed. They are not stolen or pledged.",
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
  text(melted ? "This slip records an accepted final payout after melting. Payment details are recorded separately." : "This slip records an accepted quote. Payment details are recorded separately.", L, 8, font, grey);
  return pdf.save();
}
