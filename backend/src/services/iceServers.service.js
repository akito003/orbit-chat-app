export const FALLBACK_ICE_SERVERS = Object.freeze([
  Object.freeze({ urls: "stun:stun.cloudflare.com:3478" }),
]);

export const DEFAULT_ICE_CACHE_TTL_MS = 10 * 60 * 1000;
export const DEFAULT_ICE_FETCH_TIMEOUT_MS = 5000;

function cloneIceServers(list) {
  return list.map((server) => ({ ...server }));
}

function sanitizeErrorMessage(error, secret) {
  const raw = typeof error?.message === "string" ? error.message : "Unknown error";
  if (!secret) return raw;
  return raw.split(secret).join("[REDACTED]");
}

/**
 * Creates a swappable WebRTC ICE server provider backed by Metered TURN credentials.
 * Caches successful Metered responses in memory and falls back cleanly to a public STUN
 * server without exposing credentials when unconfigured or unreachable.
 */
export function createIceServersService({
  getConfig = () => ({
    appName: process.env.METERED_APP_NAME,
    apiKey: process.env.METERED_API_KEY,
  }),
  fetchImpl = (...args) => fetch(...args),
  now = () => Date.now(),
  cacheTtlMs = DEFAULT_ICE_CACHE_TTL_MS,
  timeoutMs = DEFAULT_ICE_FETCH_TIMEOUT_MS,
  logger = console,
} = {}) {
  let cachedEntry = null;
  let inFlightPromise = null;

  function clearCache() {
    cachedEntry = null;
  }

  async function getIceServers() {
    const config = getConfig() || {};
    const appName =
      typeof config.appName === "string" ? config.appName.trim() : "";
    const apiKey = typeof config.apiKey === "string" ? config.apiKey.trim() : "";

    if (!appName || !apiKey) {
      logger.warn(
        "[ICE] Metered credentials not configured; returning fallback STUN server."
      );
      return cloneIceServers(FALLBACK_ICE_SERVERS);
    }

    const currentMs = now();
    if (
      cachedEntry &&
      currentMs < cachedEntry.expiresAt &&
      cachedEntry.appName === appName &&
      cachedEntry.apiKey === apiKey
    ) {
      return cloneIceServers(cachedEntry.servers);
    }

    if (inFlightPromise) {
      return inFlightPromise;
    }

    inFlightPromise = (async () => {
      const controller = new AbortController();
      const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const endpoint = `https://${encodeURIComponent(
          appName
        )}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(
          apiKey
        )}`;

        const response = await fetchImpl(endpoint, {
          method: "GET",
          signal: controller.signal,
        });

        if (!response || !response.ok) {
          const status = response?.status ?? "unknown";
          throw new Error(`Metered TURN API responded with status ${status}`);
        }

        const payload = await response.json();
        if (!Array.isArray(payload) || payload.length === 0) {
          throw new Error("Metered TURN API returned an empty or invalid server list");
        }

        const servers = cloneIceServers(payload);
        cachedEntry = {
          servers,
          expiresAt: now() + cacheTtlMs,
          appName,
          apiKey,
        };
        return cloneIceServers(servers);
      } catch (error) {
        const reason =
          error?.name === "AbortError"
            ? `request timed out after ${timeoutMs}ms`
            : sanitizeErrorMessage(error, apiKey);
        logger.warn(
          `[ICE] Failed to fetch Metered TURN credentials (${reason}); using fallback STUN server.`
        );
        return cloneIceServers(FALLBACK_ICE_SERVERS);
      } finally {
        clearTimeout(timeoutTimer);
        inFlightPromise = null;
      }
    })();

    return inFlightPromise;
  }

  return {
    getIceServers,
    clearCache,
  };
}

const defaultIceServersService = createIceServersService();

export async function getIceServers() {
  return defaultIceServersService.getIceServers();
}
