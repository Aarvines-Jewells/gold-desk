/** Explicit marketing channels stored on leads. Legacy values stay valid for old rows. */

export const EXPLICIT_CHANNELS = [
  "gmb", "google_ads", "meta_ads", "instagram", "website", "direct_call", "whatsapp", "walk_in", "referral",
] as const;
export type ExplicitChannel = (typeof EXPLICIT_CHANNELS)[number];

export const LEGACY_CHANNELS = ["walkin", "call", "whatsapp", "doorstep", "web", "meta", "telephony"] as const;

export const ALL_LEAD_CHANNELS = [...new Set([...LEGACY_CHANNELS, ...EXPLICIT_CHANNELS])] as string[];

export const FUNNEL_CHANNELS = [
  "gmb", "google_ads", "meta_ads", "instagram", "website", "direct_call", "whatsapp", "walk_in", "referral",
] as const;

const ALIASES: Record<string, string> = {
  gmb: "gmb",
  google_my_business: "gmb",
  google_business: "gmb",
  googleads: "google_ads",
  google_ads: "google_ads",
  adwords: "google_ads",
  google: "google_ads",
  meta: "meta_ads",
  meta_ads: "meta_ads",
  facebook: "meta_ads",
  facebook_ads: "meta_ads",
  fb_ads: "meta_ads",
  leadgen: "meta_ads",
  instagram: "instagram",
  ig: "instagram",
  instagram_dm: "instagram",
  website: "website",
  web: "website",
  rate_board: "website",
  rateboard: "website",
  direct: "direct_call",
  direct_call: "direct_call",
  call: "direct_call",
  telephony: "direct_call",
  exotel: "direct_call",
  plivo: "direct_call",
  whatsapp: "whatsapp",
  wa: "whatsapp",
  walkin: "walk_in",
  walk_in: "walk_in",
  referral: "referral",
  doorstep: "doorstep",
};

const token = (raw: string) => raw.trim().toLowerCase().replace(/[\s-]+/g, "_");

/** Map a source, channel or campaign label onto a stored lead channel. */
export function mapChannel(raw: string | null | undefined, fallback = "whatsapp"): string {
  const original = String(raw ?? "").trim();
  if (!original) return fallback;
  const key = token(original);
  if (ALIASES[key]) return ALIASES[key];
  if (ALL_LEAD_CHANNELS.includes(key)) return key;
  if (key.includes("gmb") || key.includes("my_business") || key.includes("google_business")) return "gmb";
  if (key.includes("google_ads") || key.includes("googleads") || key.includes("adwords")) return "google_ads";
  if (key.includes("instagram") || key === "ig") return "instagram";
  if (key.includes("meta") || key.includes("facebook") || key.includes("fb_")) return "meta_ads";
  if (key.includes("whatsapp") || key === "wa") return "whatsapp";
  if (key.includes("referral")) return "referral";
  if (key.includes("walk")) return "walk_in";
  if (key.includes("website") || key === "web" || key.includes("rate_board")) return "website";
  if (key.includes("direct") || key.includes("tele") || key.includes("exo") || key.includes("plivo")) return "direct_call";
  if (key.includes("google")) return "google_ads";
  return fallback;
}

/** Bucket used on the marketing funnel. Legacy channels roll into the explicit names. */
export function funnelChannel(channel: string, source = ""): string {
  const mapped = mapChannel(channel, "");
  if (FUNNEL_CHANNELS.includes(mapped as ExplicitChannel) || mapped === "doorstep") {
    return mapped === "doorstep" ? "direct_call" : mapped;
  }
  const fromSource = mapChannel(source, "");
  if (FUNNEL_CHANNELS.includes(fromSource as ExplicitChannel)) return fromSource;
  return mapped || "website";
}

export type ClickIds = {
  gclid: string;
  fbclid: string;
  wbraid: string;
  gbraid: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string;
  utm_content: string;
};

const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

export function readClickIds(src: Record<string, unknown> | URLSearchParams | FormData | null | undefined): ClickIds {
  const get = (k: string) => {
    if (!src) return "";
    if (src instanceof URLSearchParams) return clip(src.get(k), 200);
    if (typeof FormData !== "undefined" && src instanceof FormData) return clip(src.get(k), 200);
    return clip((src as Record<string, unknown>)[k], 200);
  };
  return {
    gclid: get("gclid"),
    fbclid: get("fbclid"),
    wbraid: get("wbraid"),
    gbraid: get("gbraid"),
    utm_source: get("utm_source"),
    utm_medium: get("utm_medium"),
    utm_campaign: get("utm_campaign"),
    utm_term: get("utm_term"),
    utm_content: get("utm_content"),
  };
}

export function channelLabel(channel: string): string {
  const labels: Record<string, string> = {
    gmb: "Google Business Profile",
    google_ads: "Google Ads",
    meta_ads: "Meta Ads",
    instagram: "Instagram",
    website: "Website",
    direct_call: "Direct call",
    whatsapp: "WhatsApp",
    walk_in: "Walk-in",
    walkin: "Walk-in",
    referral: "Referral",
    web: "Website",
    meta: "Meta Ads",
    telephony: "Direct call",
    call: "Direct call",
    doorstep: "Doorstep",
  };
  return labels[channel] ?? channel;
}
