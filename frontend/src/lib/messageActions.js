export const DELETE_FOR_EVERYONE_WINDOW_MS = 60 * 60 * 1000; // 1 hour

export function isMessageDeletedForEveryone(message) {
  return Boolean(message?.deletedAt);
}

/**
 * Returns true when the authenticated user is allowed to delete the message
 * for everyone: sender only, not already deleted, not a call entry, and sent
 * within DELETE_FOR_EVERYONE_WINDOW_MS (1 hour).
 */
export function canDeleteForEveryone(
  message,
  { authUserId = null, now = Date.now() } = {}
) {
  if (!message || !authUserId) return false;
  if (message.type === "call") return false;
  if (message.deletedAt) return false;
  if (message.senderId !== authUserId) return false;
  const createdMs = message.createdAt ? new Date(message.createdAt).getTime() : NaN;
  if (!Number.isFinite(createdMs)) return false;
  return now - createdMs <= DELETE_FOR_EVERYONE_WINDOW_MS;
}

/**
 * Copy is available only for non-deleted, non-call messages that have text.
 */
export function canCopyMessage(message) {
  if (!message || message.deletedAt || message.type === "call") return false;
  const text = typeof message.text === "string"
    ? message.text
    : typeof message.content === "string"
    ? message.content
    : "";
  return Boolean(text.trim());
}

export function getCopyableMessageText(message) {
  if (!canCopyMessage(message)) return "";
  return typeof message.text === "string" ? message.text : message.content;
}

/**
 * Formats a reply preview object (or raw message for the reply bar) into short text.
 */
export function formatReplyPreviewText(preview) {
  if (!preview) return "";
  if (preview.deleted || preview.deletedAt) return "Message deleted";
  const text = typeof preview.text === "string" ? preview.text.trim() : "";
  if (text) return text;
  const mediaType =
    preview.mediaType ||
    (preview.image ? "image" : preview.video ? "video" : preview.type === "call" ? "call" : null);
  if (mediaType === "image") return "Photo";
  if (mediaType === "video") return "Video";
  if (mediaType === "call") return "Call";
  return "Message";
}

/**
 * Applies a reply-deleted tombstone patch to any message whose replyTo/replyPreview
 * points at `deletedMessageId`.
 */
export function patchReplyPreviewsForDeleted(messages = [], deletedMessageId) {
  if (!deletedMessageId || !Array.isArray(messages)) return messages;
  let changed = false;
  const next = messages.map((msg) => {
    const replyId = msg?.replyTo || msg?.replyPreview?._id;
    if (replyId !== deletedMessageId) return msg;
    if (msg.replyPreview?.deleted) return msg;
    changed = true;
    return {
      ...msg,
      replyPreview: {
        _id: deletedMessageId,
        senderId: msg.replyPreview?.senderId ?? null,
        deleted: true,
        text: "Message deleted",
        mediaType: null,
      },
    };
  });
  return changed ? next : messages;
}
