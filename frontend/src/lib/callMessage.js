/**
 * Shared helpers for rendering and categorizing voice and video call history messages.
 */

export function isCallMessage(message) {
  return Boolean(message && message.type === "call");
}

export function getCallMode(message) {
  return message?.call?.mode === "video" ? "video" : "audio";
}

export function formatCallDurationCompact(durationSeconds) {
  const safe = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function isUnreadEligibleMessage(message) {
  if (!message) return false;
  if (message.deletedAt) return false;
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
  const mode = getCallMode(message);
  const isVideo = mode === "video";
  const status = message?.call?.status || "completed";
  const durationSeconds = Math.max(0, Math.floor(Number(message?.call?.durationSeconds) || 0));
  const baseLabel = isVideo ? "Video call" : "Voice call";

  if (status === "missed") {
    return isOwn
      ? {
          label: "No answer",
          icon: isVideo ? "video_off" : "missed",
          tone: "missed",
          mode,
        }
      : {
          label: isVideo ? "Missed video call" : "Missed voice call",
          icon: isVideo ? "video_off" : "missed",
          tone: "missed",
          mode,
        };
  }

  if (status === "cancelled") {
    return isOwn
      ? {
          label: "Cancelled call",
          icon: isVideo ? "video_off" : "off",
          tone: "muted",
          mode,
        }
      : {
          label: isVideo ? "Missed video call" : "Missed voice call",
          icon: isVideo ? "video_off" : "missed",
          tone: "missed",
          mode,
        };
  }

  if (status === "rejected") {
    return {
      label: isVideo ? "Declined video call" : "Declined voice call",
      icon: isVideo ? "video_off" : "off",
      tone: isOwn ? "missed" : "muted",
      mode,
    };
  }

  return {
    label:
      durationSeconds > 0
        ? `${baseLabel} ${formatCallDurationCompact(durationSeconds)}`
        : baseLabel,
    icon: isVideo ? "video" : "phone",
    tone: "default",
    mode,
  };
}

/**
 * Returns compact sidebar preview metadata for a call message.
 */
export function getCallSidebarPreview(lastMsg, { authUserId = null } = {}) {
  if (!isCallMessage(lastMsg)) return null;
  const mode = getCallMode(lastMsg);
  const isVideo = mode === "video";
  const status = lastMsg.call?.status || "completed";
  const isOwn = Boolean(authUserId && lastMsg.senderId === authUserId);

  if (status === "missed" || (status === "cancelled" && !isOwn)) {
    return {
      label: isVideo ? "Missed video call" : "Missed voice call",
      isMissed: true,
      mode,
    };
  }

  return {
    label: isVideo ? "Video call" : "Voice call",
    isMissed: false,
    mode,
  };
}
