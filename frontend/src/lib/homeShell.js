export const CHAT_FILTER_TABS = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "online", label: "Online" },
];

/**
 * Returns the next active filter tab id for keyboard tablist navigation.
 */
export function getNextFilterTab(currentId, key) {
  const ids = CHAT_FILTER_TABS.map((t) => t.id);
  const currentIdx = Math.max(0, ids.indexOf(currentId));

  if (key === "ArrowRight") return ids[(currentIdx + 1) % ids.length];
  if (key === "ArrowLeft") return ids[(currentIdx - 1 + ids.length) % ids.length];
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  return null;
}

/**
 * Filters a list of conversation objects client-side by tab and search query.
 */
export function filterConversations(
  conversations,
  { tab = "all", query = "", onlineUsers = [], unreadCounts = {}, isFriendList = true } = {}
) {
  const list = Array.isArray(conversations) ? conversations : [];
  const lowerQuery = String(query || "").trim().toLowerCase();
  const onlineSet = new Set(Array.isArray(onlineUsers) ? onlineUsers : []);

  return list.filter((user) => {
    if (!user?._id) return false;
    if (lowerQuery && !(user.fullName || "").toLowerCase().includes(lowerQuery)) {
      return false;
    }
    if (tab === "unread") {
      return (unreadCounts?.[user._id] || 0) > 0;
    }
    if (tab === "online") {
      return isFriendList && onlineSet.has(user._id);
    }
    return true;
  });
}

/**
 * Picks up to `limit` friends for the Orbit rail: online friends first, then most recent activity.
 */
export function getRailFriends(
  friends,
  { onlineUsers = [], dmMap = new Map(), limit = 5 } = {}
) {
  if (!Array.isArray(friends) || friends.length === 0) return [];
  const onlineSet = new Set(Array.isArray(onlineUsers) ? onlineUsers : []);

  const enriched = friends.map((friend) => {
    const dmEntry = dmMap instanceof Map ? dmMap.get(friend._id) : dmMap?.[friend._id];
    const tsRaw = dmEntry?.lastMessage?.createdAt || friend?.lastMessage?.createdAt || 0;
    const timestamp = tsRaw ? new Date(tsRaw).getTime() || 0 : 0;
    return {
      ...friend,
      isOnline: onlineSet.has(friend._id),
      lastActivityTs: timestamp,
    };
  });

  enriched.sort((a, b) => {
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    if (b.lastActivityTs !== a.lastActivityTs) return b.lastActivityTs - a.lastActivityTs;
    return (a.fullName || "").localeCompare(b.fullName || "");
  });

  return enriched.slice(0, Math.max(0, limit));
}

/**
 * Computes the total unread message count across all peers for nav badges.
 */
export function getTotalUnreadCount(unreadCounts = {}) {
  if (!unreadCounts || typeof unreadCounts !== "object") return 0;
  let total = 0;
  for (const val of Object.values(unreadCounts)) {
    const n = Number(val);
    if (Number.isFinite(n) && n > 0) total += n;
  }
  return total;
}

/**
 * Determines whether the mobile floating bottom pill nav should be shown.
 * Visible only below 768px and hidden while inside an open chat.
 */
export function shouldShowMobileBottomPill({ isDesktop = false, hasSelectedUser = false } = {}) {
  return !isDesktop && !hasSelectedUser;
}
