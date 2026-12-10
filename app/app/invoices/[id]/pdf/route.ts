import { requireUser } from "@/lib/auth";
import { getInvoice } from "@/lib/books-data";
import { buildInvoice } from "@/lib/invoice-pdf";
import { audit } from "@/lib/server";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser(["owner", "manager", "accountant"]);
  const id = Number((await params).id);
  const invoice = Number.isInteger(id) ? await getInvoice(id) : null;
  if (!invoice) return new Response("Not found", { status: 404 });
  await audit(user.id, "Invoice opened", invoice.number);
  const bytes = await buildInvoice(invoice);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="invoice-${invoice.number.replace(/\//g, "-")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
