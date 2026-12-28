import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { inr2 } from "./format";

const safe = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

export type Payslip = {
  brand: string;
  staff: string;
  role: string;
  month: string;
  store: string;
  daysInMonth: number;
  lwpDays: number;
  paidLeaveDays: number;
  presentDays: number;
  basic: number;
  hra: number;
  allowances: number;
  incentives: number;
  lwpDeduction: number;
  pfEmployee: number;
  esicEmployee: number;
  pt: number;
  tds: number;
  gross: number;
  net: number;
};

export async function buildPayslip(v: Payslip): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Payslip ${v.staff} ${v.month}`);
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const grey = rgb(0.4, 0.4, 0.4);
  let y = 800;
  const text = (s: string, x: number, size = 11, f = font, color = rgb(0, 0, 0)) =>
    page.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, x: number, size = 11, f = font) =>
    page.drawText(safe(s), { x: x - f.widthOfTextAtSize(safe(s), size), y, size, font: f });

  text(v.brand, 40, 18, bold); y -= 18;
  text("PAYSLIP", 40, 12, bold, grey); y -= 22;
  text(`Staff: ${v.staff}`, 40); right(v.month, 555); y -= 16;
  text(`Role: ${v.role}${v.store ? `  ·  ${v.store}` : ""}`, 40, 10, font, grey); y -= 22;
  text(`Days in month ${v.daysInMonth}  ·  Present ${v.presentDays}  ·  Paid leave ${v.paidLeaveDays}  ·  LWP ${v.lwpDays}`, 40, 10); y -= 24;

  const row = (label: string, amount: number) => {
    text(label, 40); right(inr2(amount), 555); y -= 16;
  };
  text("Earnings", 40, 11, bold); y -= 18;
  row("Basic", v.basic); row("HRA", v.hra); row("Allowances", v.allowances); row("Gram incentives", v.incentives);
  text("Gross", 40, 11, bold); right(inr2(v.gross), 555, 11, bold); y -= 22;
  text("Deductions", 40, 11, bold); y -= 18;
  row("LWP", v.lwpDeduction); row("PF (employee)", v.pfEmployee); row("ESIC (employee)", v.esicEmployee);
  row("Professional tax", v.pt); row("TDS", v.tds);
  y -= 8;
  text("Net pay", 40, 13, bold); right(inr2(v.net), 555, 13, bold); y -= 28;
  text("This slip is generated from the monthly payroll run. Ask accounts if a figure looks wrong.", 40, 9, font, grey);
  return pdf.save();
}
