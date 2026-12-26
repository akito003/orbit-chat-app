export const SCROLL_STICKY_THRESHOLD_PX = 120;

/**
 * Returns true when the scroll container is within `threshold` pixels of the bottom.
 */
export function isNearBottom(
  { scrollHeight, scrollTop, clientHeight } = {},
  threshold = SCROLL_STICKY_THRESHOLD_PX
) {
  const safeHeight = Number(scrollHeight) || 0;
  const safeTop = Number(scrollTop) || 0;
  const safeClient = Number(clientHeight) || 0;
  return safeHeight - safeTop - safeClient <= threshold;
}

/**
 * Returns a stable React/animation identity for a message.
 * Preserves clientId across optimistic-to-server replacements (e.g., AI chat).
 */
export function getMessageStableKey(message, fallbackIndex = null) {
  if (!message) {
    return fallbackIndex !== null && fallbackIndex !== undefined
      ? `idx:${fallbackIndex}`
      : null;
  }
  if (message.clientId) return String(message.clientId);
  if (message._id) return String(message._id);
  return fallbackIndex !== null && fallbackIndex !== undefined
    ? `idx:${fallbackIndex}`
    : null;
}

/**
 * Decides which message identities should play a one-time entrance animation
 * and mutates `seenKeys` to record every message present in this pass.
 *
 * - Never animates on initial conversation load.
 * - Never animates messages added by loading older history (prepends).
 * - Animates each newly appended message identity at most once.
 */
export function collectAnimatedMessageKeys(
  messages,
  seenKeys,
  { isInitialLoad = false, isPrepend = false } = {}
) {
  const toAnimate = new Set();
  if (!Array.isArray(messages) || messages.length === 0) {
    return toAnimate;
  }

  for (let i = 0; i < messages.length; i++) {
    const key = getMessageStableKey(messages[i], i);
    if (!key) continue;

    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (!isInitialLoad && !isPrepend) {
      toAnimate.add(key);
    }
  }

  return toAnimate;
}
