export const MAX_COMPOSER_LINES = 5;
export const COMPOSER_LINE_HEIGHT_PX = 20;
export const COMPOSER_PADDING_Y_PX = 20;

/**
 * Returns true on primary-touch devices (phones/tablets) where Enter should
 * insert a newline and the Send button sends the message.
 */
export function isTouchPrimaryDevice(
  matchMediaFn =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? (q) => window.matchMedia(q)
      : null
) {
  if (typeof matchMediaFn !== "function") return false;
  try {
    return Boolean(matchMediaFn("(pointer: coarse)")?.matches);
  } catch {
    return false;
  }
}

/**
 * Returns true when an Input Method Editor (IME) composition is active.
 */
export function isImeComposing(event) {
  return Boolean(
    event?.isComposing ||
      event?.nativeEvent?.isComposing ||
      event?.keyCode === 229
  );
}

/**
 * Determines whether a keydown event on the message composer should send:
 * - Never while an IME is composing.
 * - On touch devices: Enter inserts a newline; send button sends.
 * - On desktop: Enter sends; Shift+Enter inserts a newline.
 */
export function shouldSendOnKeyDown(
  event,
  { isTouch = isTouchPrimaryDevice() } = {}
) {
  if (!event || event.key !== "Enter") return false;
  if (isImeComposing(event)) return false;
  if (isTouch) return false;
  if (event.shiftKey) return false;
  return true;
}

/**
 * Computes auto-growing textarea height capped at `maxLines` lines.
 */
export function computeComposerHeight(
  scrollHeight,
  {
    lineHeight = COMPOSER_LINE_HEIGHT_PX,
    paddingY = COMPOSER_PADDING_Y_PX,
    maxLines = MAX_COMPOSER_LINES,
  } = {}
) {
  const minHeight = lineHeight + paddingY;
  const maxHeight = maxLines * lineHeight + paddingY;
  const safeScroll = Number.isFinite(Number(scrollHeight))
    ? Math.max(minHeight, Math.ceil(Number(scrollHeight)))
    : minHeight;
  return {
    heightPx: Math.min(maxHeight, safeScroll),
    isScrollable: safeScroll > maxHeight,
    maxHeightPx: maxHeight,
  };
}
