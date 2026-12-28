/** Read JSON or form bodies used by Exotel, Plivo and Meta. */
export async function readRequestBody(req: Request): Promise<{ raw: string; body: Record<string, unknown> }> {
  const raw = await req.text();
  const ct = req.headers.get("content-type") ?? "";
  if (!raw) return { raw, body: {} };
  if (ct.includes("application/json") || raw.trim().startsWith("{") || raw.trim().startsWith("[")) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { raw, body: parsed as Record<string, unknown> };
      }
      return { raw, body: { payload: parsed } };
    } catch {
      /* fall through to form parsing */
    }
  }
  const params = new URLSearchParams(raw);
  const body: Record<string, unknown> = {};
  for (const [k, v] of params.entries()) body[k] = v;
  return { raw, body };
}

export function str(body: Record<string, unknown>, keys: string[], max = 200): string {
  for (const k of keys) {
    const v = body[k];
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim().slice(0, max);
  }
  return "";
}
