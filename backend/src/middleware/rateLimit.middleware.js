import { RATE_LIMITS } from "../config/rateLimits.config.js";

function pruneExpired(map, currentMs) {
  for (const [k, entry] of map.entries()) {
    if (currentMs > entry.resetAt) {
      map.delete(k);
    }
  }
}

function evictIfNeeded(map, maxEntries, currentMs) {
  if (map.size < maxEntries) return;
  pruneExpired(map, currentMs);
  while (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function setRetryAfterHeader(res, resetAt, currentMs) {
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - currentMs) / 1000));
  if (typeof res?.set === "function") {
    res.set("Retry-After", String(retryAfterSeconds));
  } else if (typeof res?.setHeader === "function") {
    res.setHeader("Retry-After", String(retryAfterSeconds));
  }
}

export function defaultRateLimitKey(req) {
  const userId = req.user?._id?.toString?.() || req.user?.id?.toString?.();
  if (userId) {
    return `user:${userId}`;
  }
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  return `ip:${ip}`;
}

/**
 * Reusable in-memory sliding/fixed-window rate limiter middleware factory.
 * Keys by authenticated user ID when available, else IP address.
 * Sets Retry-After header and returns HTTP 429 JSON on limit breach.
 */
export function createRateLimiter({
  windowMs,
  max,
  message = "Too many requests. Please try again later.",
  keyGenerator = defaultRateLimitKey,
  maxEntries = 10_000,
  cleanupIntervalMs = 5 * 60 * 1000,
  now = () => Date.now(),
} = {}) {
  const attempts = new Map();

  let cleanupTimer = null;
  if (cleanupIntervalMs > 0) {
    cleanupTimer = setInterval(() => {
      pruneExpired(attempts, now());
    }, cleanupIntervalMs);
    if (typeof cleanupTimer.unref === "function") {
      cleanupTimer.unref();
    }
  }

  const middleware = (req, res, next) => {
    const currentMs = now();
    const key = keyGenerator(req);

    if (attempts.size > 100) {
      pruneExpired(attempts, currentMs);
    }

    const entry = attempts.get(key);
    if (!entry || currentMs > entry.resetAt) {
      evictIfNeeded(attempts, maxEntries, currentMs);
      attempts.set(key, { count: 1, resetAt: currentMs + windowMs });
      return next();
    }

    if (entry.count >= max) {
      setRetryAfterHeader(res, entry.resetAt, currentMs);
      return res.status(429).json({ message });
    }

    entry.count += 1;
    return next();
  };

  middleware._store = attempts;
  middleware.pruneExpired = () => pruneExpired(attempts, now());
  middleware.stopCleanup = () => {
    if (cleanupTimer) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
  };

  return middleware;
}

/**
 * In-memory rate limiter for the public legacy migration endpoint.
 * Enforces both per-(IP, email) and IP-wide limits, prunes expired entries,
 * and bounds Map growth without resetting active rate-limit windows.
 */
export function createMigrateRateLimiter({
  windowMs = RATE_LIMITS.MIGRATE_LOGIN.windowMs,
  maxAttempts = RATE_LIMITS.MIGRATE_LOGIN.max,
  ipMaxAttempts = RATE_LIMITS.MIGRATE_LOGIN.ipMax,
  maxEntries = 10_000,
  cleanupIntervalMs = 5 * 60 * 1000,
  now = () => Date.now(),
} = {}) {
  const pairAttempts = new Map();
  const ipAttempts = new Map();

  let cleanupTimer = null;
  if (cleanupIntervalMs > 0) {
    cleanupTimer = setInterval(() => {
      const currentMs = now();
      pruneExpired(pairAttempts, currentMs);
      pruneExpired(ipAttempts, currentMs);
    }, cleanupIntervalMs);
    if (typeof cleanupTimer.unref === "function") {
      cleanupTimer.unref();
    }
  }

  function checkAndIncrement(map, key, limit, currentMs) {
    const entry = map.get(key);
    if (!entry || currentMs > entry.resetAt) {
      evictIfNeeded(map, maxEntries, currentMs);
      map.set(key, { count: 1, resetAt: currentMs + windowMs });
      return { allowed: true, resetAt: currentMs + windowMs };
    }

    if (entry.count >= limit) {
      return { allowed: false, resetAt: entry.resetAt };
    }

    entry.count += 1;
    return { allowed: true, resetAt: entry.resetAt };
  }

  const middleware = (req, res, next) => {
    const currentMs = now();
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const email =
      typeof req.body?.email === "string"
        ? req.body.email.trim().toLowerCase()
        : "";
    const pairKey = `${ip}:${email}`;
    const ipKey = `ip:${ip}`;

    if (pairAttempts.size > 100) pruneExpired(pairAttempts, currentMs);
    if (ipAttempts.size > 100) pruneExpired(ipAttempts, currentMs);

    const ipResult = checkAndIncrement(ipAttempts, ipKey, ipMaxAttempts, currentMs);
    if (!ipResult.allowed) {
      setRetryAfterHeader(res, ipResult.resetAt, currentMs);
      return res.status(429).json({
        message: RATE_LIMITS.MIGRATE_LOGIN.message,
      });
    }

    const pairResult = checkAndIncrement(pairAttempts, pairKey, maxAttempts, currentMs);
    if (!pairResult.allowed) {
      setRetryAfterHeader(res, pairResult.resetAt, currentMs);
      return res.status(429).json({
        message: RATE_LIMITS.MIGRATE_LOGIN.message,
      });
    }

    return next();
  };

  middleware._stores = { pairAttempts, ipAttempts, pruneExpired };
  middleware.stopCleanup = () => {
    if (cleanupTimer) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
  };
  return middleware;
}
