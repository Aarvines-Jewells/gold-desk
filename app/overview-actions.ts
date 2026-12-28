"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { query } from "@/lib/db";
import { sendOwnerSnapshot } from "@/lib/digest";
import { todayIST } from "@/lib/rules";
import { viewStoreId } from "@/lib/scope";
import { audit, fail } from "@/lib/server";

export async function sendOwnerEodSnapshot() {
  const user = await requireUser(["owner", "area_manager"]);
  await sendOwnerSnapshot();
  await audit(user.id, "Owner EOD snapshot sent", todayIST());
  revalidatePath("/app/overview");
  redirect("/app/overview?saved=1");
}

export async function saveFounderTarget(form: FormData) {
  const user = await requireUser(["owner"]);
  const path = "/app/overview";
  const metric = String(form.get("metric") ?? "").trim().slice(0, 40);
  const value = Number(form.get("value"));
  if (!metric || !Number.isFinite(value)) fail(path, "Enter a target metric and value.");
  const month = todayIST().slice(0, 8) + "01";
  const storeId = await viewStoreId(user);
  await query(
    `insert into founder_targets (store_id, month, metric, value) values ($1,$2::date,$3,$4)
     on conflict do nothing`,
    [storeId, month, metric, value],
  );
  await query(
    `update founder_targets set value = $4 where month = $2::date and metric = $3 and coalesce(store_id, 0) = coalesce($1::int, 0)`,
    [storeId, month, metric, value],
  );
  await audit(user.id, "Founder target saved", `${metric}=${value}`);
  revalidatePath(path);
  redirect(`${path}?saved=1`);
}
