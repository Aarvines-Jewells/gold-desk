import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { toCsv } from "./register";

export type BeatRow = {
  signed_at: Date; number: string; legal_name: string | null; customer_name: string;
  phone: string; address: string | null; items: string | null; gross: number | null; total: number | null;
  staff: string; cctv_camera: string | null; cctv_nvr: string | null; cctv_clip: string | null;
};

const stamp = (d: Date) =>
  new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" }).replace(",", "");

export function beatRegisterCsv(rows: BeatRow[]): string {
  return toCsv(
    ["Date and time (IST)", "Ticket", "Seller", "Mobile", "Address", "Items", "Gross g", "Amount Rs", "Staff", "Camera", "NVR", "Clip"],
    rows.map((r) => [
      stamp(r.signed_at), r.number, r.legal_name ?? r.customer_name, r.phone, r.address ?? "", r.items ?? "",
      (r.gross ?? 0).toFixed(3), r.total ?? 0, r.staff, r.cctv_camera ?? "", r.cctv_nvr ?? "", r.cctv_clip ?? "",
    ]),
  );
}

export async function beatRegisterPdf(rows: BeatRow[], store: string, from: string, to: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([842, 595]);
  const write = (text: string, x: number, y: number, size = 9, f = font) => page.drawText(text.slice(0, 90), { x, y, size, font: f, color: rgb(0.1, 0.1, 0.1) });
  write("Local police beat register", 36, 560, 16, bold);
  write(`${store}  ${from} to ${to}`, 36, 540, 10);
  write("This is a shop record for a written request. It is not a police form by itself.", 36, 524, 8);
  let y = 500;
  write("When", 36, y, 8, bold); write("Ticket", 130, y, 8, bold); write("Seller", 210, y, 8, bold);
  write("Mobile", 360, y, 8, bold); write("Gross g", 440, y, 8, bold); write("Amount", 500, y, 8, bold); write("CCTV", 580, y, 8, bold);
  y -= 16;
  for (const r of rows) {
    if (y < 40) {
      page = doc.addPage([842, 595]);
      y = 560;
    }
    write(stamp(r.signed_at), 36, y, 8);
    write(r.number, 130, y, 8);
    write(r.legal_name ?? r.customer_name, 210, y, 8);
    write(r.phone, 360, y, 8);
    write((r.gross ?? 0).toFixed(3), 440, y, 8);
    write(String(r.total ?? 0), 500, y, 8);
    write([r.cctv_camera, r.cctv_nvr, r.cctv_clip].filter(Boolean).join(" / ") || "—", 580, y, 8);
    y -= 14;
  }
  return doc.save();
}
