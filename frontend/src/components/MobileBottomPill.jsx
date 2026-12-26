import { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { Compass, MessageSquare, User } from "lucide-react";
import { useChatStore } from "../store/useChatStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { getTotalUnreadCount } from "../lib/homeShell.js";

const MobileBottomPill = ({ visible = true }) => {
  const { pathname } = useLocation();
  const unreadCounts = useChatStore((s) => s.unreadCounts);
  const incomingRequests = useFriendStore((s) => s.incomingRequests);

  const totalUnread = useMemo(
    () => getTotalUnreadCount(unreadCounts),
    [unreadCounts]
  );

  if (!visible) return null;

  const isChatsActive = pathname === "/";
  const isDiscoverActive = pathname === "/discover";
  const isProfileActive = pathname === "/profile";

  const linkClass = (active) =>
    `relative flex flex-col items-center justify-center min-h-[44px] min-w-[68px] px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
      active
        ? "bg-violet/25 text-text"
        : "text-muted hover:text-text"
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      data-mobile-bottom-pill
      className="md:hidden fixed left-1/2 -translate-x-1/2 z-30 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] glass rounded-full px-2 py-1.5 shadow-2xl flex items-center gap-1"
    >
      <Link
        to="/"
        aria-label={totalUnread > 0 ? `Chats, ${totalUnread} unread` : "Chats"}
        aria-current={isChatsActive ? "page" : undefined}
        className={linkClass(isChatsActive)}
      >
        <MessageSquare className="w-5 h-5" aria-hidden="true" />
        <span className="mt-0.5 leading-none">Chats</span>
        {totalUnread > 0 && (
          <span
            data-mobile-unread-badge
            className="motion-badge-enter absolute top-0.5 right-2.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-crimson text-void font-mono font-bold text-[10px] leading-none"
          >
            {totalUnread > 99 ? "99+" : totalUnread}
          </span>
        )}
      </Link>

      <Link
        to="/discover"
        aria-label={
          incomingRequests.length > 0
            ? `Discover, ${incomingRequests.length} pending requests`
            : "Discover"
        }
        aria-current={isDiscoverActive ? "page" : undefined}
        className={linkClass(isDiscoverActive)}
      >
        <Compass className="w-5 h-5" aria-hidden="true" />
        <span className="mt-0.5 leading-none">Discover</span>
        {incomingRequests.length > 0 && (
          <span
            data-mobile-requests-badge
            className="motion-badge-enter absolute top-0.5 right-2.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-crimson text-void font-mono font-bold text-[10px] leading-none"
          >
            {incomingRequests.length > 9 ? "9+" : incomingRequests.length}
          </span>
        )}
      </Link>

      <Link
        to="/profile"
        aria-label="Profile"
        aria-current={isProfileActive ? "page" : undefined}
        className={linkClass(isProfileActive)}
      >
        <User className="w-5 h-5" aria-hidden="true" />
        <span className="mt-0.5 leading-none">Profile</span>
      </Link>
    </nav>
  );
};

export default MobileBottomPill;
