// Shared CORS & Redirect Origin Allowlist for St. Mary's Syro-Malabar Parish Edge Functions

const DEFAULT_ALLOWED_ORIGINS = [
  "https://parish-7tg.pages.dev",
  "https://app.stmarysyroclt.org",
  "https://stmarysyroclt.org",
  "https://www.stmarysyroclt.org",
  "https://stmarys-hub.github.io",
];

function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_ORIGINS);
  const extra = Deno.env.get("ALLOWED_ORIGINS") ?? "";
  for (const item of extra.split(",")) {
    const clean = item.trim().replace(/\/+$/, "");
    if (clean.startsWith("https://")) {
      allowed.add(clean);
    }
  }
  if (Deno.env.get("ALLOW_LOCAL_ORIGIN") === "true") {
    allowed.add("http://localhost:5173");
    allowed.add("http://127.0.0.1:5173");
    allowed.add("http://localhost:4173");
    allowed.add("http://localhost:4321");
  }
  return allowed;
}

export function isAllowedOrigin(origin: string | null | undefined): boolean {
  if (!origin) return false;
  const clean = origin.trim().replace(/\/+$/, "");
  return getAllowedOrigins().has(clean);
}

export function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin");
  const allowedOrigin = isAllowedOrigin(origin) ? origin!.trim().replace(/\/+$/, "") : DEFAULT_ALLOWED_ORIGINS[0];

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, x-supabase-client-platform, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function sanitizeParishRedirectUrl(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    const origin = `${parsed.protocol}//${parsed.host}`;
    if (isAllowedOrigin(origin)) {
      return parsed.toString();
    }
    if (
      Deno.env.get("ALLOW_LOCAL_ORIGIN") === "true" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}
