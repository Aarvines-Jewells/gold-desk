/** Tally, Zoho and GSTR files. No identity numbers beyond what a tax invoice already carries (buyer GSTIN). */

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function tallyXml(entries: { date: string; memo: string; lines: { name: string; debit: number; credit: number }[] }[]): string {
  const vouchers = entries.map((e) => {
    const lines = e.lines.map((l) => {
      const debit = l.debit > 0;
      const amount = (debit ? -l.debit : l.credit).toFixed(2);
      return `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(l.name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amount}</AMOUNT></ALLLEDGERENTRIES.LIST>`;
    }).join("");
    return `<TALLYMESSAGE><VOUCHER VCHTYPE="Journal" ACTION="Create"><DATE>${e.date.replace(/-/g, "")}</DATE><NARRATION>${xml(e.memo)}</NARRATION><VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>${lines}</VOUCHER></TALLYMESSAGE>`;
  }).join("");
  return `<?xml version="1.0" encoding="utf-8"?><ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>${vouchers}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
}

export function zohoCsv(rows: { date: string; account: string; debit: number; credit: number; memo: string }[]): string {
  const head = "Journal Date,Account,Debit,Credit,Notes";
  const body = rows.map((r) => [r.date, csv(r.account), r.debit.toFixed(2), r.credit.toFixed(2), csv(r.memo)].join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}

export function gstrSalesCsv(rows: { number: string; date: string; buyer: string; gstin: string; hsn: string; taxable: number; gst: number; total: number }[]): string {
  const head = "Invoice number,Date,Buyer,GSTIN,HSN,Taxable value,GST,Total";
  const body = rows.map((r) => [csv(r.number), r.date, csv(r.buyer), csv(r.gstin), r.hsn, r.taxable.toFixed(2), r.gst.toFixed(2), r.total.toFixed(2)].join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}

const csv = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
