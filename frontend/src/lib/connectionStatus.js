/**
 * Computes the minimal connection status banner state from auth, browser online,
 * and Socket.IO connection states. Returns null when the banner should be hidden.
 */
export function getConnectionBannerState({ authUser, isOnline, connectionStatus }) {
  if (!authUser) return null;

  if (isOnline === false || connectionStatus === "offline") {
    return {
      variant: "offline",
      label: "You're offline",
    };
  }

  if (connectionStatus === "reconnecting") {
    return {
      variant: "reconnecting",
      label: "Reconnecting...",
    };
  }

  if (connectionStatus === "auth_failed") {
    return {
      variant: "error",
      label: "Connection lost. Refresh to reconnect.",
    };
  }

  return null;
}
