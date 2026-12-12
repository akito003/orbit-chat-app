export const DEFAULT_CORS_ORIGINS = ["http://localhost:5173"];

export function parseCorsOrigins(raw = process.env.CORS_ORIGIN) {
  if (typeof raw !== "string" || !raw.trim()) {
    return [...DEFAULT_CORS_ORIGINS];
  }
  const origins = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return origins.length > 0 ? origins : [...DEFAULT_CORS_ORIGINS];
}

export function getTrustProxySetting(raw = process.env.TRUST_PROXY) {
  if (typeof raw === "number") {
    return Number.isInteger(raw) && raw > 0 ? raw : false;
  }
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === "false" || trimmed === "0") {
    return false;
  }
  if (trimmed === "true" || trimmed === "1") {
    return 1;
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    return parsed > 0 ? parsed : false;
  }
  return false;
}
