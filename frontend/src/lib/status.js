export const STATUS_MAX_TEXT_LENGTH = 40;
export const STATUS_MAX_EMOJI_LENGTH = 8;

export const STATUS_PRESETS = [
  { id: "locking-in", emoji: "⚡", text: "locking in" },
  { id: "bumping-tunes", emoji: "🎧", text: "bumping tunes" },
  { id: "in-the-lab", emoji: "🧪", text: "in the lab" },
  { id: "afk", emoji: "💤", text: "afk" },
];

export const STATUS_DURATIONS = [
  { id: "1h", label: "1 hour" },
  { id: "4h", label: "4 hours" },
  { id: "today", label: "Today" },
  { id: "24h", label: "24 hours" },
];

const ALLOWED_DURATIONS = new Set(STATUS_DURATIONS.map((d) => d.id));
const PICTOGRAPHIC_REGEX = /\p{Extended_Pictographic}/u;
const FLAG_REGEX = /^\p{Regional_Indicator}{2}$/u;
const KEYCAP_REGEX = /^[0-9#*]\uFE0F?\u20E3$/u;

const graphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "grapheme" })
    : null;

function isEmojiGrapheme(segment) {
  if (!segment || segment.length > STATUS_MAX_EMOJI_LENGTH) return false;
  return (
    PICTOGRAPHIC_REGEX.test(segment) ||
    FLAG_REGEX.test(segment) ||
    KEYCAP_REGEX.test(segment)
  );
}

/**
 * Returns minutes ahead of UTC (matches backend convention, e.g., +330 for IST, -300 for EST).
 */
export function getLocalUtcOffsetMinutes(date = new Date()) {
  const offset = -date.getTimezoneOffset();
  return Object.is(offset, -0) ? 0 : offset;
}

/**
 * Returns true if the status object has content and an expiration strictly in the future.
 */
export function isStatusActive(status, now = Date.now()) {
  if (!status || !status.expiresAt) return false;
  const expiresMs = new Date(status.expiresAt).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= now) return false;
  const emoji = typeof status.emoji === "string" ? status.emoji.trim() : "";
  const text = typeof status.text === "string" ? status.text.trim() : "";
  return Boolean(emoji || text);
}

/**
 * Formats remaining time as "<1m left", "45m left", or "2h left".
 * Returns null if expired or invalid.
 */
export function formatStatusRemaining(expiresAt, now = Date.now()) {
  if (!expiresAt) return null;
  const expiresMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expiresMs)) return null;
  const diffMs = expiresMs - now;
  if (diffMs <= 0) return null;

  if (diffMs < 60_000) return "<1m left";
  if (diffMs < 3_600_000) {
    return `${Math.ceil(diffMs / 60_000)}m left`;
  }
  return `${Math.floor(diffMs / 3_600_000)}h left`;
}

/**
 * Splits a leading single emoji (if present) from a custom status input string.
 */
export function parseStatusInput(rawValue = "") {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) return { emoji: "", text: "" };

  const segments = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(trimmed), (s) => s.segment)
    : Array.from(trimmed);

  const first = segments[0] || "";
  if (isEmojiGrapheme(first)) {
    return {
      emoji: first,
      text: segments.slice(1).join("").trim(),
    };
  }

  return { emoji: "", text: trimmed };
}

/**
 * Validates the Set Status sheet draft and returns the API payload for PUT /api/status.
 */
export function validateStatusDraft({ emoji = "", text = "", duration = "4h" } = {}) {
  const cleanEmoji = String(emoji || "").trim();
  const cleanText = String(text || "").trim();

  if (!cleanEmoji && !cleanText) {
    return {
      valid: false,
      error: "Add an emoji or a short status message.",
    };
  }

  if (cleanEmoji) {
    if (cleanEmoji.length > STATUS_MAX_EMOJI_LENGTH) {
      return {
        valid: false,
        error: `Emoji must be ${STATUS_MAX_EMOJI_LENGTH} characters or fewer.`,
      };
    }
    const segments = graphemeSegmenter
      ? Array.from(graphemeSegmenter.segment(cleanEmoji), (s) => s.segment)
      : Array.from(cleanEmoji);
    if (segments.length !== 1 || !isEmojiGrapheme(segments[0])) {
      return {
        valid: false,
        error: "Use a single valid emoji.",
      };
    }
  }

  if (cleanText.length > STATUS_MAX_TEXT_LENGTH) {
    return {
      valid: false,
      error: `Status text must be ${STATUS_MAX_TEXT_LENGTH} characters or fewer.`,
    };
  }

  if (!ALLOWED_DURATIONS.has(duration)) {
    return {
      valid: false,
      error: "Choose a valid duration.",
    };
  }

  const payload = {
    emoji: cleanEmoji,
    text: cleanText,
    duration,
    ...(duration === "today" ? { utcOffsetMinutes: getLocalUtcOffsetMinutes() } : {}),
  };

  return { valid: true, payload };
}

/**
 * Returns accepted friends who currently have an active (unexpired) status,
 * sorted most recently updated first.
 */
export function getFriendsWithActiveStatus(friends = [], now = Date.now()) {
  if (!Array.isArray(friends) || friends.length === 0) return [];
  return friends
    .filter((friend) => friend?._id && isStatusActive(friend.status, now))
    .sort((a, b) => {
      const timeA = a.status?.updatedAt ? new Date(a.status.updatedAt).getTime() || 0 : 0;
      const timeB = b.status?.updatedAt ? new Date(b.status.updatedAt).getTime() || 0 : 0;
      if (timeA !== timeB) return timeB - timeA;
      return (a.fullName || "").localeCompare(b.fullName || "");
    });
}
