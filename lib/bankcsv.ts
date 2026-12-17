/** Reads a bank statement CSV. Accepts common Indian export layouts. */

export type BankCsvRow = { date: string; narration: string; amount: number; utr: string };

const split = (line: string) => {
  const out: string[] = [];
  let cur = "", q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === "," && !q) { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, "");

const dateOf = (s: string) => {
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  return "";
};

/** Positive amount is money in. Withdrawals are negative. */
export function parseBankCsv(text: string): BankCsvRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const head = split(lines[0]).map(norm);
  const idx = (names: string[]) => head.findIndex((h) => names.includes(h));
  const dateI = idx(["date", "txndate", "valuedate", "transactiondate"]);
  const narrI = idx(["narration", "description", "particulars", "remarks", "details"]);
  const amtI = idx(["amount", "amt"]);
  const debitI = idx(["debit", "withdrawal", "withdrawalamount"]);
  const creditI = idx(["credit", "deposit", "depositamount"]);
  const utrI = idx(["utr", "reference", "ref", "chequeno", "chqrefno", "transactionid"]);
  if (dateI < 0 || (amtI < 0 && debitI < 0 && creditI < 0)) return [];
  const num = (s: string) => {
    const n = Number(s.replace(/[,₹\s]/g, "").replace(/^\((.*)\)$/, "-$1"));
    return Number.isFinite(n) ? n : 0;
  };
  const rows: BankCsvRow[] = [];
  for (const line of lines.slice(1)) {
    const c = split(line);
    const date = dateOf(c[dateI] ?? "");
    if (!date) continue;
    const amount = amtI >= 0 ? num(c[amtI] ?? "") : r2(num(c[creditI] ?? "") - num(c[debitI] ?? ""));
    if (amount === 0) continue;
    rows.push({
      date,
      narration: (c[narrI] ?? "").slice(0, 300),
      amount,
      utr: (c[utrI] ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 30),
    });
  }
  return rows;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type CsvMatch = "matched" | "amount_differs" | "missing";

/** Matches statement rows to payouts and refiner receipts by UTR. */
export function matchBankRows(rows: BankCsvRow[], books: { utr: string; amount: number }[]): { row: BankCsvRow; status: CsvMatch; bookAmount: number | null }[] {
  return rows.map((row) => {
    if (row.utr.length < 6) return { row, status: "missing" as const, bookAmount: null };
    const hit = books.find((b) => b.utr.toUpperCase() === row.utr);
    if (!hit) return { row, status: "missing" as const, bookAmount: null };
    const same = Math.abs(Math.abs(row.amount) - Math.abs(hit.amount)) < 0.05;
    return { row, status: same ? "matched" as const : "amount_differs" as const, bookAmount: hit.amount };
  });
}
