import "server-only";
import { query, tx, type Query } from "./db";
import { notifyInApp, sendOutbound } from "./notify";
import { planPickups, type PickupStaff, type PickupStore } from "./pickup";
import { todayIST } from "./rules";

type Ready = { id: number; name: string; lot_ids: number[] | null; lot_fine: number; loose: number };

/** Creates one pickup per store that has gold ready. A second call the same day does nothing. */
export async function runDailyPickup(day = todayIST()) {
  const [ran] = await query("select 1 from pickup_runs where day = $1::date", [day]);
  if (ran) return { day, created: 0, alreadyRan: true };

  const stores = await query<Ready>(
    `select s.id, s.name,
            (select coalesce(array_agg(l.id), '{}') from lots l where l.store_id = s.id and l.status = 'open'
                and exists (select 1 from lot_tickets lt where lt.lot_id = l.id)) as lot_ids,
            (select coalesce(sum(lt.fine), 0)::float8 from lot_tickets lt join lots l on l.id = lt.lot_id
              where l.store_id = s.id and l.status = 'open') as lot_fine,
            (select coalesce(sum((it.gross_weight - it.deduct_weight) * it.purity / 100), 0)::float8
               from ticket_items it join tickets t on t.id = it.ticket_id
              where t.store_id = s.id and t.status = 'signed'
                and it.stage = case when t.estimate_at is null then 'quote' else 'melt' end
                and (select coalesce(sum(p.amount),0) from payments p where p.ticket_id = t.id and p.reversed_at is null) >= t.total
                and not exists (select 1 from lot_tickets lt where lt.ticket_id = t.id)) as loose
       from stores s
      where s.active and not s.is_test`,
  );
  const people = await query<PickupStaff>(
    `select id, name, store_id as "storeId", role, duty, active, email, coalesce(phone, '') as phone from users where active`,
  );
  const input: PickupStore[] = stores.map((s) => ({
    storeId: s.id,
    name: s.name,
    fineGrams: Number(s.lot_fine) + Number(s.loose),
    lotIds: (Array.isArray(s.lot_ids) ? s.lot_ids : []).map(Number).filter((n) => n > 0),
    looseGrams: Number(s.loose),
  }));
  const jobs = planPickups(input, people);
  const [partner] = await query<{ id: number; name: string; email: string }>(
    "select id, name, email from partners where active and kind = 'refiner' and name not like 'TEST%' order by preferred desc, id limit 1",
  );

  const created = await tx(async (q) => {
    const [again] = await q("select 1 from pickup_runs where day = $1::date", [day]);
    if (again) return 0;
    await q("insert into pickup_runs (day, detail) values ($1::date, $2)", [day, `${jobs.length} store${jobs.length === 1 ? "" : "s"}`]);
    for (const job of jobs) {
      const [{ id }] = await q<{ id: number }>(
        `insert into dispatches (store_id, partner_id, status, assigned_to, pickup_date, note, created_by)
         values ($1,$2,'planned',$3,$4::date,$5,$6) returning id`,
        [job.storeId, partner?.id ?? null, job.assigneeId, day, job.body, job.assigneeId],
      );
      const number = `PU-${day.replace(/-/g, "")}-${String(id).padStart(4, "0")}`;
      await q("update dispatches set number = $1 where id = $2", [number, id]);
      for (const lotId of job.lotIds) {
        await q("insert into dispatch_lots (lot_id, dispatch_id) values ($1,$2) on conflict do nothing", [lotId, id]);
      }
      await notifyInApp(q, { userId: job.assigneeId, storeId: job.storeId, title: job.title, body: job.body, href: `/app/dispatch/${id}` });
      if (job.assigneeEmail) await sendOutbound(q, { channel: "email", to: job.assigneeEmail, subject: job.title, body: job.body });
      if (job.assigneePhone) await sendOutbound(q, { channel: "whatsapp", to: job.assigneePhone, body: `${job.title}. ${job.body}` });
    }
    if (partner?.email && jobs.length > 0) {
      await sendOutbound(q, {
        channel: "email", to: partner.email, subject: `Gold pickup ${day}`,
        body: jobs.map((j) => `${j.storeName}: ${j.fineGrams.toFixed(3)} g`).join("\n"),
      });
    }
    const owners = await q<{ id: number }>("select id from users where role = 'owner' and active");
    for (const o of owners) {
      await notifyInApp(q, {
        userId: o.id, storeId: null, title: `Pickups for ${day}`,
        body: jobs.length === 0 ? "No store has gold waiting today." : jobs.map((j) => `${j.storeName}: ${j.fineGrams.toFixed(3)} g`).join(". "),
        href: "/app/dispatch",
      });
    }
    return jobs.length;
  });
  return { day, created, alreadyRan: false };
}

/** Used by tests that pass their own query. The route uses runDailyPickup. */
export async function pickupStatus(q: Query, day: string) {
  const [row] = await q<{ detail: string }>("select detail from pickup_runs where day = $1::date", [day]);
  return row?.detail ?? null;
}
