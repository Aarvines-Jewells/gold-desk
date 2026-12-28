/** Explicit marketing channels and click-id capture. Pure, so it can be unit tested. */

export const EXPLICIT_CHANNELS = [
  "gmb", "google_ads", "meta_ads", "instagram", "website", "direct_call", "whatsapp", "walk_in", "referral",
] as const;
export type ExplicitChannel = (typeof EXPLICIT_CHANNELS)[number];

/** Older values already stored on leads. Kept so existing rows still pass the check. */
export const LEGACY_CHANNELS = ["walkin", "call", "doorstep", "web", "meta", "telephony"] as const;

export const ALL_LEAD_CHANNELS = [...EXPLICIT_CHANNELS, ...LEGACY_CHANNELS] as const;
export type LeadChannel = (typeof ALL_LEAD_CHANNELS)[number];

export const FUNNEL_CHANNELS = [
  "gmb", "google_ads", "meta_ads", "instagram", "website", "direct_call", "whatsapp", "walk_in", "referral", "doorstep",
] as const;

export const CHANNEL_LABEL: Record<string, string> = {
  gmb: "GMB",
  google_ads: "Google Ads",
  meta_ads: "Meta Ads",
  instagram: "Instagram",
  website: "Website",
  direct_call: "Direct Call",
  whatsapp: "WhatsApp",
  walk_in: "Walk-in",
  walkin: "Walk-in",
  referral: "Referral",
  doorstep: "Doorstep",
  call: "Direct Call",
  telephony: "Direct Call",
  web: "Website",
  meta: "Meta Ads",
};

const ALIASES: Record<string, LeadChannel> = {
  gmb: "gmb", google_my_business: "gmb", google_business: "gmb", gbp: "gmb", google_maps: "gmb",
  google_ads: "google_ads", googleads: "google_ads", adwords: "google_ads", google_ad: "google_ads", google: "google_ads",
  meta_ads: "meta_ads", meta: "meta_ads", facebook_ads: "meta_ads", fb_ads: "meta_ads", leadgen: "meta_ads", facebook: "meta_ads", fb: "meta_ads",
  instagram: "instagram", ig: "instagram", instagram_dm: "instagram", instagram_ads: "instagram",
  website: "website", web: "website", rate_board: "website", rateboard: "website", "rate-board": "website",
  direct_call: "direct_call", direct: "direct_call", call: "direct_call", telephony: "direct_call",
  exotel: "direct_call", plivo: "direct_call", phone: "direct_call",
  whatsapp: "whatsapp", wa: "whatsapp", whatsapp_business: "whatsapp",
  walk_in: "walk_in", walkin: "walk_in", "walk-in": "walk_in", shop: "walk_in",
  referral: "referral", refer: "referral",
  doorstep: "doorstep",
};

export const digitsOnly = (raw: string) => raw.replace(/\D/g, "");
export const phoneTail = (raw: string) => digitsOnly(raw).slice(-10);

export function normalizeToken(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function isLeadChannel(value: string): value is LeadChannel {
  return (ALL_LEAD_CHANNELS as readonly string[]).includes(value);
}

/** Map a source, channel or campaign string to a stored lead channel. Unknown values stay explicit when possible. */
export function mapChannel(raw: string | null | undefined, fallback: LeadChannel = "whatsapp"): LeadChannel {
  const token = normalizeToken(String(raw ?? ""));
  if (!token) return fallback;
  if (ALIASES[token]) return ALIASES[token];
  if (isLeadChannel(token)) return token;
  if (token.includes("gmb") || token.includes("google_my_business") || token.includes("maps")) return "gmb";
  if (token.includes("google") && (token.includes("ad") || token.includes("cpc") || token.includes("ppc"))) return "google_ads";
  if (token.includes("instagram") || token === "ig") return "instagram";
  if (token.includes("meta") || token.includes("facebook") || token.includes("leadgen")) return "meta_ads";
  if (token.includes("whatsapp") || token === "wa") return "whatsapp";
  if (token.includes("tele") || token.includes("exo") || token.includes("plivo") || token.includes("call")) return "direct_call";
  if (token.includes("web") || token.includes("site") || token.includes("rate")) return "website";
  if (token.includes("walk")) return "walk_in";
  if (token.includes("refer")) return "referral";
  if (token.includes("door")) return "doorstep";
  return fallback;
}

/** Funnel bucket: fold legacy channel names into the explicit set. */
export function funnelChannel(channel: string, source = ""): string {
  const mapped = mapChannel(channel || source, "website");
  if (mapped === "walkin") return "walk_in";
  if (mapped === "web") return "website";
  if (mapped === "meta") return "meta_ads";
  if (mapped === "call" || mapped === "telephony") return "direct_call";
  return mapped;
}

export type ClickIds = {
  gclid: string; fbclid: string; wbraid: string; gbraid: string;
  utm_source: string; utm_medium: string; utm_campaign: string; utm_term: string; utm_content: string;
};

const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

export function readClickIds(input: Record<string, unknown> | URLSearchParams | FormData): ClickIds {
  const get = (k: string) => {
    if (input instanceof URLSearchParams) return input.get(k);
    if (typeof FormData !== "undefined" && input instanceof FormData) return input.get(k);
    return (input as Record<string, unknown>)[k];
  };
  return {
    gclid: clip(get("gclid"), 200),
    fbclid: clip(get("fbclid"), 200),
    wbraid: clip(get("wbraid"), 200),
    gbraid: clip(get("gbraid"), 200),
    utm_source: clip(get("utm_source"), 80),
    utm_medium: clip(get("utm_medium"), 80),
    utm_campaign: clip(get("utm_campaign"), 80),
    utm_term: clip(get("utm_term"), 80),
    utm_content: clip(get("utm_content"), 80),
  };
}

/** Website enquiry: click IDs beat a blank UTM so Google/Meta clicks are not stored as generic web. */
export function channelFromVisit(ids: ClickIds, explicit?: string): LeadChannel {
  if (explicit && normalizeToken(explicit) && !["website", "web", "rate_board", "rate-board"].includes(normalizeToken(explicit))) {
    return mapChannel(explicit, "website");
  }
  if (ids.gclid || ids.gbraid || ids.wbraid) return "google_ads";
  if (ids.fbclid) return ids.utm_source && mapChannel(ids.utm_source, "meta_ads") === "instagram" ? "instagram" : "meta_ads";
  if (ids.utm_source) return mapChannel(ids.utm_source, "website");
  return "website";
}

export function channelLabel(channel: string): string {
  return CHANNEL_LABEL[channel] ?? CHANNEL_LABEL[funnelChannel(channel)] ?? channel;
}
