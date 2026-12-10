import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Invoice } from "./books-data";
import { inr2 } from "./format";

// The built-in PDF fonts only cover Latin-1; anything else would make pdf-lib throw.
const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
const day = (d: Date) => new Date(d).toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" });

export async function buildInvoice(v: Invoice): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Tax invoice ${v.number}`);
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const grey = rgb(0.4, 0.4, 0.4);
  const L = 40, R = 555;
  let y = 800;
  const text = (s: string, x: number, size = 10, f: PDFFont = font, color = rgb(0, 0, 0)) => page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, x: number, size = 10, f: PDFFont = font) => page.drawText(safe(s), { x: x - f.widthOfTextAtSize(safe(s), size), y, size, font: f });
  const rule = () => page.drawLine({ start: { x: L, y: y + 4 }, end: { x: R, y: y + 4 }, thickness: 0.5, color: grey });
  /** Breaks a long line at spaces so it stays inside the page. */
  const wrap = (s: string, width: number, size: number) => {
    const out: string[] = []; let line = "";
    for (const w of safe(s).split(/\s+/)) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > width && line) { out.push(line); line = w; } else line = next;
    }
    if (line) out.push(line);
    return out;
  };

  text(v.seller.name, L, 20, bold); right("TAX INVOICE", R, 14, bold); y -= 16;
  text(v.seller.legalName, L, 10, font, grey); y -= 13;
  for (const l of wrap(v.seller.address, 330, 9)) { text(l, L, 9, font, grey); y -= 12; }
  if (v.seller.phone) { text(`Phone: ${v.seller.phone}`, L, 9, font, grey); y -= 12; }
  text(`GSTIN ${v.seller.gstin}${v.seller.pan ? `   PAN ${v.seller.pan}` : ""}`, L, 9, font, grey); y -= 22;

  text(`Invoice no: ${v.number}`, L, 11, bold); right(`Date: ${day(v.created_at)}`, R, 11); y -= 20;
  text("Billed to", L, 9, bold); y -= 13;
  text(v.buyer_name, L, 11); y -= 13;
  for (const l of wrap(v.buyer_address ?? "", 400, 9)) { text(l, L, 9); y -= 12; }
  text(v.buyer_gstin ? `GSTIN ${v.buyer_gstin}` : "Unregistered customer (no GSTIN)", L, 9); y -= 12;
  text(`Place of supply: state code ${(v.buyer_gstin ?? v.seller.gstin).slice(0, 2)}`, L, 9); y -= 22;

  rule(); y -= 10;
  text("Description", L, 9, bold); right("HSN", 340, 9, bold); right("Weight g", 420, 9, bold); right("Taxable value", R, 9, bold); y -= 8; rule(); y -= 14;
  const lines = wrap(v.description, 250, 10);
  text(lines[0] ?? "", L); right(v.hsn, 340); right(v.weight === null ? "-" : v.weight.toFixed(3), 420); right(inr2(v.taxable), R); y -= 14;
  for (const l of lines.slice(1)) { text(l, L); y -= 14; }
  y -= 2; rule(); y -= 14;

  const half = v.gst_rate / 2;
  const row = (label: string, amount: string, f: PDFFont = font, size = 10) => { right(label, 440, size, f); right(amount, R, size, f); y -= 15; };
  row("Taxable value", inr2(v.taxable));
  if (v.igst > 0) row(`IGST ${v.gst_rate}%`, inr2(v.igst));
  else { row(`CGST ${half}%`, inr2(v.cgst)); row(`SGST ${half}%`, inr2(v.sgst)); }
  row("Invoice total", inr2(v.total), bold, 11);
  if (v.type === "exchange") {
    row(`Less: old gold bought on ${v.ref ?? "purchase voucher"}`, `- ${inr2(v.old_gold_credit)}`);
    row("Amount payable by customer", inr2(v.payable), bold, 12);
  }
  y -= 14;
  const notes = v.type === "exchange"
    ? [`GST is charged on the full value of the new piece. The old gold was bought from the customer on a separate purchase voucher (${v.ref ?? ""})`,
       "and its value is taken off the amount payable, not off the taxable value."]
    : [`Sale of melted gold from lot ${v.ref ?? ""}. GST is charged on the full sale value.`];
  for (const n of notes) { text(n, L, 8, font, grey); y -= 11; }
  if (v.status === "cancelled") {
    y -= 10;
    text(`CANCELLED: ${v.cancel_reason ?? ""}`.slice(0, 100), L, 12, bold, rgb(0.7, 0, 0)); y -= 16;
  }
  y = 90;
  right(`For ${v.seller.legalName}`, R, 10); y -= 40;
  right("Authorised signatory", R, 9);
  y = 40;
  text("This is a computer-generated invoice.", L, 8, font, grey);
  return pdf.save();
}
