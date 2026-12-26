import { AlertCircle, RefreshCw, WifiOff } from "lucide-react";
import { useAuthStore } from "../store/useAuthStore.js";
import { getConnectionBannerState } from "../lib/connectionStatus.js";

const ConnectionBanner = () => {
  const { authUser, isOnline, connectionStatus } = useAuthStore();
  const banner = getConnectionBannerState({
    authUser,
    isOnline,
    connectionStatus,
  });

  if (!banner) return null;

  const variantClasses =
    banner.variant === "reconnecting"
      ? "bg-amber-500/10 border-amber-500/25 text-amber-300"
      : "bg-rose-500/10 border-rose-500/25 text-rose-300";

  return (
    <div
      role="status"
      aria-live="polite"
      className={`motion-enter-rise w-full border-b px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-2 shrink-0 ${variantClasses}`}
    >
      {banner.variant === "offline" && <WifiOff className="w-3.5 h-3.5 shrink-0" />}
      {banner.variant === "reconnecting" && (
        <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
      )}
      {banner.variant === "error" && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
      <span>{banner.label}</span>
    </div>
  );
};

export default ConnectionBanner;
