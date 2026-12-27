import User from "../models/user.model.js";

export const STATUS_MAX_TEXT_LENGTH = 40;
export const STATUS_MAX_EMOJI_LENGTH = 8;
export const ALLOWED_STATUS_DURATIONS = new Set(["1h", "4h", "today", "24h"]);
export const MIN_UTC_OFFSET_MINUTES = -720; // UTC-12:00
export const MAX_UTC_OFFSET_MINUTES = 840; // UTC+14:00

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F-\u009F]/; // eslint-disable-line no-control-regex
const PICTOGRAPHIC_REGEX = /\p{Extended_Pictographic}/u;
const FLAG_REGEX = /^\p{Regional_Indicator}{2}$/u;
const KEYCAP_REGEX = /^[0-9#*]\uFE0F?\u20E3$/u;

const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "grapheme" })
    : null;

function isSingleEmoji(value) {
  if (typeof value !== "string" || !value) return false;
  if (value.length > STATUS_MAX_EMOJI_LENGTH) return false;
  if (CONTROL_CHAR_REGEX.test(value)) return false;

  if (graphemeSegmenter) {
    const segments = Array.from(graphemeSegmenter.segment(value));
    if (segments.length !== 1) return false;
  }

  return (
    PICTOGRAPHIC_REGEX.test(value) ||
    FLAG_REGEX.test(value) ||
    KEYCAP_REGEX.test(value)
  );
}

/**
 * Validates `utcOffsetMinutes` (minutes ahead of UTC, e.g., +330 for IST, -300 for EST).
 * Defaults to 0 (UTC) when undefined/null.
 */
export function parseUtcOffsetMinutes(rawOffset) {
  if (rawOffset === undefined || rawOffset === null) {
    return { valid: true, value: 0 };
  }
  if (typeof rawOffset !== "number" || !Number.isInteger(rawOffset)) {
    return {
      valid: false,
      message: "utcOffsetMinutes must be an integer between -720 and 840.",
    };
  }
  if (rawOffset < MIN_UTC_OFFSET_MINUTES || rawOffset > MAX_UTC_OFFSET_MINUTES) {
    return {
      valid: false,
      message: "utcOffsetMinutes must be between -720 and 840.",
    };
  }
  return { valid: true, value: rawOffset };
}

/**
 * Computes the expiration Date for a valid status duration.
 */
export function computeStatusExpiresAt(
  duration,
  { now = Date.now(), utcOffsetMinutes = 0 } = {}
) {
  if (duration === "1h") return new Date(now + 60 * 60 * 1000);
  if (duration === "4h") return new Date(now + 4 * 60 * 60 * 1000);
  if (duration === "24h") return new Date(now + 24 * 60 * 60 * 1000);

  if (duration === "today") {
    const offsetMs = utcOffsetMinutes * 60 * 1000;
    const shifted = new Date(now + offsetMs);
    shifted.setUTCHours(23, 59, 59, 999);
    const endOfDayMs = shifted.getTime() - offsetMs;
    return new Date(Math.max(endOfDayMs, now + 1000));
  }

  throw new Error(`Unsupported status duration: ${duration}`);
}

/**
 * Validates PUT /api/status request payload.
 */
export function validateStatusPayload(body, { now = Date.now() } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { valid: false, message: "Invalid status payload." };
  }

  const { emoji: rawEmoji, text: rawText, duration, utcOffsetMinutes } = body;

  if (rawEmoji !== undefined && rawEmoji !== null && typeof rawEmoji !== "string") {
    return { valid: false, message: "emoji must be a string." };
  }
  if (rawText !== undefined && rawText !== null && typeof rawText !== "string") {
    return { valid: false, message: "text must be a string." };
  }

  const emoji = typeof rawEmoji === "string" ? rawEmoji.trim() : "";
  const text = typeof rawText === "string" ? rawText.trim() : "";

  if (!emoji && !text) {
    return {
      valid: false,
      message: "Status must include at least an emoji or short text.",
    };
  }

  if (emoji) {
    if (emoji.length > STATUS_MAX_EMOJI_LENGTH) {
      return {
        valid: false,
        message: `emoji cannot exceed ${STATUS_MAX_EMOJI_LENGTH} characters.`,
      };
    }
    if (CONTROL_CHAR_REGEX.test(emoji)) {
      return {
        valid: false,
        message: "emoji must not contain control characters.",
      };
    }
    if (!isSingleEmoji(emoji)) {
      return {
        valid: false,
        message: "emoji must be a single valid emoji character.",
      };
    }
  }

  if (text) {
    if (CONTROL_CHAR_REGEX.test(text)) {
      return {
        valid: false,
        message: "text must not contain control characters.",
      };
    }
    if (text.length > STATUS_MAX_TEXT_LENGTH) {
      return {
        valid: false,
        message: `text cannot exceed ${STATUS_MAX_TEXT_LENGTH} characters.`,
      };
    }
  }

  if (typeof duration !== "string" || !ALLOWED_STATUS_DURATIONS.has(duration)) {
    return {
      valid: false,
      message: "duration must be one of '1h', '4h', 'today', or '24h'.",
    };
  }

  let parsedOffset = 0;
  if (duration === "today" || (utcOffsetMinutes !== undefined && utcOffsetMinutes !== null)) {
    const offsetResult = parseUtcOffsetMinutes(utcOffsetMinutes);
    if (!offsetResult.valid) {
      return { valid: false, message: offsetResult.message };
    }
    parsedOffset = offsetResult.value;
  }

  const expiresAt = computeStatusExpiresAt(duration, {
    now,
    utcOffsetMinutes: parsedOffset,
  });
  const updatedAt = new Date(now);

  return {
    valid: true,
    status: {
      emoji,
      text,
      expiresAt,
      updatedAt,
    },
  };
}

/**
 * Returns a safe, serialized status object ONLY when:
 * - The viewer is an accepted friend OR the status owner (`isSelf`), AND
 * - `expiresAt` is strictly in the future relative to `now`, AND
 * - At least one of `emoji` or `text` is non-empty.
 * Otherwise returns `null`.
 */
export function serializeStatus(
  status,
  { isFriend = false, isSelf = false, now = Date.now() } = {}
) {
  if (!status || (!isFriend && !isSelf)) return null;

  const plain = typeof status.toObject === "function" ? status.toObject() : status;
  if (!plain || !plain.expiresAt) return null;

  const expiresMs = new Date(plain.expiresAt).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= now) {
    return null;
  }

  const emoji = typeof plain.emoji === "string" ? plain.emoji : "";
  const text = typeof plain.text === "string" ? plain.text : "";
  if (!emoji && !text) return null;

  const updatedMs = plain.updatedAt ? new Date(plain.updatedAt).getTime() : NaN;

  return {
    emoji,
    text,
    expiresAt: new Date(expiresMs).toISOString(),
    updatedAt: Number.isFinite(updatedMs)
      ? new Date(updatedMs).toISOString()
      : new Date(now).toISOString(),
  };
}

/**
 * Unsets expired statuses in MongoDB. Intended to run inside the existing
 * periodic cleanup scheduler (no separate cron timer).
 */
export async function cleanupExpiredStatuses(deps = {}) {
  const { UserModel = User, now = () => Date.now() } = deps;
  const result = await UserModel.updateMany(
    { "status.expiresAt": { $lte: new Date(now()) } },
    { $unset: { status: "" } }
  );
  const clearedCount = result?.modifiedCount ?? result?.nModified ?? 0;
  return { clearedCount };
}
