import { isCallMessage } from "./callMessage.js";
import { formatDate } from "./utils.js";

function getMessageSenderKey(message, { isAi = false } = {}) {
  if (!message || isCallMessage(message)) return null;
  if (isAi) {
    return message.role === "user" ? "ai-self" : "ai-assistant";
  }
  return message.senderId ? String(message.senderId) : null;
}

function sameCluster(a, b, { isAi = false } = {}) {
  if (!a || !b) return false;
  if (isCallMessage(a) || isCallMessage(b)) return false;

  const senderA = getMessageSenderKey(a, { isAi });
  const senderB = getMessageSenderKey(b, { isAi });
  if (!senderA || !senderB || senderA !== senderB) return false;

  const dateA = a.createdAt ? formatDate(a.createdAt) : "";
  const dateB = b.createdAt ? formatDate(b.createdAt) : "";
  return dateA === dateB;
}

/**
 * Computes cluster position for message at `index`:
 * "call" | "single" | "first" | "middle" | "last"
 */
export function getBubbleGroupPosition(messages, index, { isAi = false } = {}) {
  if (!Array.isArray(messages) || index < 0 || index >= messages.length) {
    return "single";
  }
  const current = messages[index];
  if (!current || isCallMessage(current)) return "call";

  const matchesPrev = sameCluster(messages[index - 1], current, { isAi });
  const matchesNext = sameCluster(current, messages[index + 1], { isAi });

  if (matchesPrev && matchesNext) return "middle";
  if (!matchesPrev && matchesNext) return "first";
  if (matchesPrev && !matchesNext) return "last";
  return "single";
}

/**
 * Returns adaptive corner radius classes:
 * 22px outer corners, flattening to 6px on sides touching another bubble in the cluster.
 */
export function getBubbleCornerClasses(position = "single", isOwn = false) {
  if (position === "single" || position === "call") {
    return "rounded-[22px]";
  }
  if (isOwn) {
    if (position === "first") return "rounded-t-[22px] rounded-bl-[22px] rounded-br-[6px]";
    if (position === "middle") return "rounded-l-[22px] rounded-r-[6px]";
    return "rounded-b-[22px] rounded-tl-[22px] rounded-tr-[6px]";
  }
  if (position === "first") return "rounded-t-[22px] rounded-br-[22px] rounded-bl-[6px]";
  if (position === "middle") return "rounded-r-[22px] rounded-l-[6px]";
  return "rounded-b-[22px] rounded-tr-[22px] rounded-tl-[6px]";
}

/**
 * Captures the first unread incoming message in the loaded window before
 * seen-receipt tracking marks it as read.
 *
 * Returns `{ messageKey, count }` or `null` when there are no unread incoming
 * messages or when `hintUnreadCount` indicates the first unread message is
 * older than the loaded window.
 */
export function findUnreadRiftAnchor(
  messages,
  { authUserId, isAi = false, hintUnreadCount = 0 } = {}
) {
  if (isAi || !authUserId || !Array.isArray(messages) || messages.length === 0) {
    return null;
  }

  const unreadIncoming = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg || isCallMessage(msg)) continue;
    const isIncoming = msg.senderId && String(msg.senderId) !== String(authUserId);
    if (!isIncoming) continue;
    if (msg.receiptsTracked !== true) continue;
    if (!msg.seenAt) {
      unreadIncoming.push(msg);
    }
  }

  if (unreadIncoming.length === 0) return null;
  if (hintUnreadCount > 0 && hintUnreadCount > unreadIncoming.length) {
    // First unread message is outside the currently loaded window; skip divider.
    return null;
  }

  const firstUnread = unreadIncoming[0];
  const key = firstUnread.clientId || firstUnread._id || null;
  if (!key) return null;

  return {
    messageKey: String(key),
    count: hintUnreadCount > 0 ? hintUnreadCount : unreadIncoming.length,
  };
}

/**
 * Returns the lowercase mono status label and color tone for ChatHeader.
 */
export function getChatHeaderStatus({
  isAi = false,
  isFriend = false,
  isOnline = false,
  isTyping = false,
} = {}) {
  if (isAi) return { text: "active", tone: "muted" };
  if (!isFriend) return { text: "not connected · history only", tone: "muted" };
  if (isTyping) return { text: "typing…", tone: "violet" };
  if (isOnline) return { text: "online", tone: "success" };
  return { text: "offline", tone: "muted" };
}

/**
 * Formats duration seconds as mm:ss.
 */
export function formatCallTimer(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/**
 * Formats the active call pill text: "LIVE · mm:ss · name".
 */
export function formatLiveCallPill(totalSeconds, peerName = "") {
  const safeName = String(peerName || "").trim() || "Call";
  return `LIVE · ${formatCallTimer(totalSeconds)} · ${safeName}`;
}
