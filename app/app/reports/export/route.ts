import { requireUser } from "@/lib/auth";
import { REPORTS, readFilters, reportCsv, type ReportName } from "@/lib/report-files";
import { audit } from "@/lib/server";

export async function GET(req: Request) {
  const user = await requireUser(["owner", "manager", "accountant"]);
  const q = new URL(req.url).searchParams;
  const name = q.get("report") ?? "";
  if (!(name in REPORTS)) return new Response("Unknown report", { status: 404 });
  const f = readFilters({ from: q.get("from"), to: q.get("to"), source: q.get("source"), staff: q.get("staff") });
  const { csv, rows } = await reportCsv(name as ReportName, f, user.role === "owner");
  await audit(user.id, "Report downloaded", `${REPORTS[name as ReportName]}, ${f.from} to ${f.to}, ${rows} rows`);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="gold-desk-${name}-${f.from}-to-${f.to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
