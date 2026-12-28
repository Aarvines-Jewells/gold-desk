import "server-only";
import { query } from "./db";
import { sendOutbound } from "./notify";
import { radarRows } from "./radar";
import { refreshAlerts } from "./alerts";
import { todayIST } from "./rules";
import { latestBullion } from "./bullion";

async function eodBody(day: string) {
  await refreshAlerts();
  const rows = await radarRows();
  const bullion = await latestBullion();
  const lines = rows.map((r) =>
    `${r.code}: cash Rs ${Math.round(r.cash).toLocaleString("en-IN")}, vault ${r.vault_g.toFixed(1)} g, transit ${r.transit_g.toFixed(1)} g, P&L Rs ${Math.round(r.pnl).toLocaleString("en-IN")}`,
  );
  const body = [
    `Gold Desk EOD ${day}`,
    bullion ? `Bullion ${bullion.source} Rs ${bullion.rate}/g` : "Bullion rate: manual board",
    ...lines,
  ].join("\n");
  return { body, stores: rows.length };
}

async function sendEodToOwners(day: string, body: string) {
  const owners = await query<{ email: string; phone: string }>("select email, coalesce(phone,'') as phone from users where role = 'owner' and active");
  for (const o of owners) {
    if (o.phone) await sendOutbound(query, { channel: "whatsapp", to: o.phone, body });
    await sendOutbound(query, { channel: "email", to: o.email, subject: `Gold Desk EOD ${day}`, body });
  }
}

export async function runEodDigest(day = todayIST()) {
  const [ran] = await query("select 1 from digest_runs where day = $1::date", [day]);
  if (ran) return { day, alreadyRan: true };
  const { body, stores } = await eodBody(day);
  await sendEodToOwners(day, body);
  await query("insert into digest_runs (day, detail) values ($1::date, $2)", [day, `${stores} stores`]);
  return { day, alreadyRan: false, stores };
}

/** Owner-triggered snapshot. Uses the same WhatsApp/email pipeline as the nightly digest, even if the cron already ran. */
export async function sendOwnerSnapshot(day = todayIST()) {
  const { body, stores } = await eodBody(day);
  await sendEodToOwners(day, `Owner snapshot\n${body}`);
  return { day, stores };
}

export async function sendSlipWhatsApp(phone: string, verifyUrl: string, ticket: string) {
  await sendOutbound(query, {
    channel: "whatsapp",
    to: phone,
    body: `Your Aarvines purchase ${ticket} is signed. Verify the slip: ${verifyUrl}`,
  });
}

export async function sendReviewWhatsApp(phone: string, url: string) {
  if (!url) return;
  await sendOutbound(query, {
    channel: "whatsapp",
    to: phone,
    body: `Thank you for selling to Aarvines. If the visit was fair, a Google review helps other families: ${url}`,
  });
}
