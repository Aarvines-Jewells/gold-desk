import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { toCsv } from "@/lib/register";
import { audit } from "@/lib/server";

export async function GET(req: Request) {
  const owner = await requireUser(["owner"]);
  const id = Number(new URL(req.url).searchParams.get("id"));
  const [row] = await query<{ subject: string; grounds: string; flags: string; amount: number | null; kind: string; suspicion_on: string; due_on: string; linked_tickets: string[] }>(
    "select subject, grounds, flags, amount, kind, suspicion_on::text, due_on::text, linked_tickets from str_cases where id = $1",
    [id],
  );
  if (!row) return new Response("Not found", { status: 404 });
  await query("update str_cases set status = 'exported', exported_at = now() where id = $1 and status = 'draft'", [id]);
  await audit(owner.id, "STR draft exported", row.subject);
  const csv = toCsv(
    ["Subject", "Kind", "Suspicion date", "Due date", "Amount", "Grounds", "Flags", "Linked tickets"],
    [[row.subject, row.kind, row.suspicion_on, row.due_on, row.amount ?? "", row.grounds, row.flags, (row.linked_tickets ?? []).join(" ")]],
  );
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=\"str-draft.csv\"" } });
}
