/**
 * Shared helpers for rendering and categorizing voice call history messages.
 */

export function isCallMessage(message) {
  return Boolean(message && message.type === "call");
}

export function formatCallDurationCompact(durationSeconds) {
  const safe = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function isUnreadEligibleMessage(message) {
  if (!message) return false;
  if (isCallMessage(message)) {
    return message.call?.status === "missed";
  }
  return true;
}

/**
 * Returns display metadata for a call message bubble given viewer role.
 * `isOwn === true` means the viewer is the caller (senderId).
 */
export function getCallMessageDisplay(message, { isOwn = false } = {}) {
  const status = message?.call?.status || "completed";
  const durationSeconds = Math.max(0, Math.floor(Number(message?.call?.durationSeconds) || 0));

  if (status === "missed") {
    return isOwn
      ? { label: "No answer", icon: "missed", tone: "missed" }
      : { label: "Missed voice call", icon: "missed", tone: "missed" };
  }

  if (status === "cancelled") {
    return isOwn
      ? { label: "Cancelled call", icon: "off", tone: "muted" }
      : { label: "Missed voice call", icon: "missed", tone: "missed" };
  }

  if (status === "rejected") {
    return {
      label: "Declined voice call",
      icon: "off",
      tone: isOwn ? "missed" : "muted",
    };
  }

  return {
    label:
      durationSeconds > 0
        ? `Voice call ${formatCallDurationCompact(durationSeconds)}`
        : "Voice call",
    icon: "phone",
    tone: "default",
  };
}

/**
 * Returns compact sidebar preview metadata for a call message.
 */
export function getCallSidebarPreview(lastMsg, { authUserId = null } = {}) {
  if (!isCallMessage(lastMsg)) return null;
  const status = lastMsg.call?.status || "completed";
  const isOwn = Boolean(authUserId && lastMsg.senderId === authUserId);

  if (status === "missed" || (status === "cancelled" && !isOwn)) {
    return { label: "Missed voice call", isMissed: true };
  }

  return { label: "Voice call", isMissed: false };
}
