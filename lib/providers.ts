/** Provider-agnostic payout, penny-drop and PAN adapters. Test mode when keys are missing. */

export type PanResult = { ok: boolean; status: "verified" | "mismatch" | "invalid" | "test" | "skipped"; name: string; provider: string };
export type PennyResult = { ok: boolean; status: "matched" | "mismatch" | "failed" | "test" | "skipped"; name: string; provider: string };
export type PayoutResult = { ok: boolean; utr: string; provider: string; mode: "live" | "test"; error?: string };

const env = (k: string) => (process.env[k] ?? "").trim();

export function payoutProviderName(): "razorpayx" | "cashfree" | "test" {
  if (env("RAZORPAYX_KEY") && env("RAZORPAYX_SECRET")) return "razorpayx";
  if (env("CASHFREE_CLIENT_ID") && env("CASHFREE_CLIENT_SECRET")) return "cashfree";
  return "test";
}

export function panProviderName(): "karza" | "surepass" | "test" {
  if (env("KARZA_API_KEY")) return "karza";
  if (env("SUREPASS_TOKEN")) return "surepass";
  return "test";
}

const panOk = (pan: string) => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan);

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function verifyPan(pan: string, legalName: string): Promise<PanResult> {
  const id = pan.trim().toUpperCase();
  if (!panOk(id)) return { ok: false, status: "invalid", name: "", provider: panProviderName() };
  const provider = panProviderName();
  if (provider === "test") {
    return { ok: true, status: "test", name: legalName, provider: "test" };
  }
  if (provider === "karza") {
    const json = await postJson(env("KARZA_PAN_URL") || "https://api.karza.in/v2/pan", { "x-karza-key": env("KARZA_API_KEY") }, { pan: id, consent: "Y" });
    const name = String((json?.result as { name?: string } | undefined)?.name ?? json?.name ?? "");
    const ok = Boolean(json) && name.length > 0;
    return { ok, status: ok ? "verified" : "mismatch", name, provider };
  }
  const json = await postJson(env("SUREPASS_PAN_URL") || "https://kyc-api.surepass.io/api/v1/pan/pan", { authorization: `Bearer ${env("SUREPASS_TOKEN")}` }, { id_number: id });
  const name = String((json?.data as { full_name?: string } | undefined)?.full_name ?? "");
  const ok = Boolean(json) && name.length > 0;
  return { ok, status: ok ? "verified" : "mismatch", name, provider };
}

export async function pennyDrop(account: string, ifsc: string, legalName: string): Promise<PennyResult> {
  const provider = payoutProviderName();
  if (provider === "test") {
    return { ok: true, status: "test", name: legalName, provider: "test" };
  }
  if (provider === "razorpayx") {
    const auth = Buffer.from(`${env("RAZORPAYX_KEY")}:${env("RAZORPAYX_SECRET")}`).toString("base64");
    const json = await postJson(
      env("RAZORPAYX_PENNY_URL") || "https://api.razorpay.com/v1/fund_accounts/validations",
      { authorization: `Basic ${auth}` },
      { account_number: env("RAZORPAYX_ACCOUNT") || undefined, fund_account: { account_type: "bank_account", bank_account: { name: legalName, ifsc, account_number: account } } },
    );
    const name = String((json?.results as { registered_name?: string } | undefined)?.registered_name ?? json?.registered_name ?? "");
    const ok = Boolean(json) && name.length > 0;
    return { ok, status: ok ? "matched" : "failed", name, provider };
  }
  const json = await postJson(
    env("CASHFREE_PENNY_URL") || "https://payout-api.cashfree.com/payout/v1/validation/bankDetails",
    { "x-client-id": env("CASHFREE_CLIENT_ID"), "x-client-secret": env("CASHFREE_CLIENT_SECRET") },
    { name: legalName, phone: "9999999999", bankAccount: account, ifsc },
  );
  const name = String((json?.data as { nameAtBank?: string } | undefined)?.nameAtBank ?? "");
  const ok = Boolean(json) && name.length > 0;
  return { ok, status: ok ? "matched" : "failed", name, provider };
}

export async function sendPayout(p: {
  amount: number; mode: "imps" | "neft" | "rtgs" | "upi"; account?: string; ifsc?: string; upi?: string; name: string; ref: string;
}): Promise<PayoutResult> {
  const provider = payoutProviderName();
  if (provider === "test") {
    const utr = `TEST${Date.now().toString(36).toUpperCase()}${p.ref}`.slice(0, 22);
    return { ok: true, utr, provider: "test", mode: "test" };
  }
  if (provider === "razorpayx") {
    const auth = Buffer.from(`${env("RAZORPAYX_KEY")}:${env("RAZORPAYX_SECRET")}`).toString("base64");
    const json = await postJson(
      env("RAZORPAYX_PAYOUT_URL") || "https://api.razorpay.com/v1/payouts",
      { authorization: `Basic ${auth}` },
      {
        account_number: env("RAZORPAYX_ACCOUNT"),
        amount: p.amount * 100,
        currency: "INR",
        mode: p.mode.toUpperCase(),
        purpose: "payout",
        fund_account: p.mode === "upi"
          ? { account_type: "vpa", vpa: { address: p.upi }, contact: { name: p.name } }
          : { account_type: "bank_account", bank_account: { name: p.name, ifsc: p.ifsc, account_number: p.account } },
        queue_if_low_balance: true,
        reference_id: p.ref,
      },
    );
    const utr = String(json?.utr ?? json?.id ?? "");
    if (!json || !utr) return { ok: false, utr: "", provider, mode: "live", error: "Payout provider did not return a UTR." };
    return { ok: true, utr, provider, mode: "live" };
  }
  const json = await postJson(
    env("CASHFREE_PAYOUT_URL") || "https://payout-api.cashfree.com/payout/v1/directTransfer",
    { "x-client-id": env("CASHFREE_CLIENT_ID"), "x-client-secret": env("CASHFREE_CLIENT_SECRET") },
    {
      amount: p.amount, transferId: p.ref, transferMode: p.mode,
      beneDetails: { name: p.name, bankAccount: p.account, ifsc: p.ifsc, vpa: p.upi },
    },
  );
  const utr = String((json?.data as { utr?: string } | undefined)?.utr ?? json?.utr ?? "");
  if (!json || !utr) return { ok: false, utr: "", provider, mode: "live", error: "Payout provider did not return a UTR." };
  return { ok: true, utr, provider, mode: "live" };
}

export function namesClose(a: string, b: string): boolean {
  const words = (s: string) => s.toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter((w) => w && !["MR", "MRS", "MS", "SHRI", "SMT"].includes(w)).sort();
  const x = words(a), y = words(b);
  return x.length > 0 && x.length === y.length && x.every((w, i) => w === y[i]);
}
