import { useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Compass, MessageSquare, User, Zap } from "lucide-react";
import { useChatStore } from "../store/useChatStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { APP_NAME } from "../lib/brand.js";
import { getRailFriends, getTotalUnreadCount } from "../lib/homeShell.js";

const OrbitRail = ({ className = "" }) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const { users, selectedUser, setSelectedUser, unreadCounts } = useChatStore();
  const { onlineUsers } = useAuthStore();
  const { friends, incomingRequests } = useFriendStore();

  const totalUnread = useMemo(
    () => getTotalUnreadCount(unreadCounts),
    [unreadCounts]
  );

  const railFriends = useMemo(() => {
    const dmMap = new Map(users.map((u) => [u._id, u]));
    return getRailFriends(friends, { onlineUsers, dmMap, limit: 5 });
  }, [friends, onlineUsers, users]);

  const isChatsActive = pathname === "/";
  const isDiscoverActive = pathname === "/discover";
  const isProfileActive = pathname === "/profile";

  const handleSelectFriend = (friend) => {
    setSelectedUser(friend);
    if (pathname !== "/") {
      navigate("/");
    }
  };

  const navItemClass = (active) =>
    `relative flex items-center justify-center w-11 h-11 rounded-xl border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
      active
        ? "bg-violet/20 border-violet/45 text-text"
        : "bg-transparent border-transparent text-muted hover:text-text hover:bg-surface/80"
    }`;

  return (
    <aside
      aria-label="Workspace rail"
      className={`hidden md:flex flex-col items-center shrink-0 w-[72px] lg:w-[84px] h-full border-r border-rim bg-void/65 py-4 gap-3 ${className}`.trim()}
    >
      {/* Logo mark */}
      <Link
        to="/"
        aria-label={`${APP_NAME} home`}
        title={APP_NAME}
        className="flex items-center justify-center w-11 h-11 rounded-xl bg-violet-button text-white shadow-hard hover:bg-violet transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet mb-1"
      >
        <Zap className="w-5 h-5 fill-white" aria-hidden="true" />
      </Link>

      {/* Primary Navigation */}
      <nav aria-label="Primary navigation" className="flex flex-col items-center gap-2">
        <Link
          to="/"
          aria-label={totalUnread > 0 ? `Chats, ${totalUnread} unread` : "Chats"}
          aria-current={isChatsActive ? "page" : undefined}
          title="Chats"
          className={navItemClass(isChatsActive)}
        >
          <MessageSquare className="w-5 h-5" aria-hidden="true" />
          {totalUnread > 0 && (
            <span
              data-rail-unread-badge
              className="motion-badge-enter absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-crimson text-void font-mono font-bold text-[10px] leading-none"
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
          title="Discover"
          className={navItemClass(isDiscoverActive)}
        >
          <Compass className="w-5 h-5" aria-hidden="true" />
          {incomingRequests.length > 0 && (
            <span
              data-rail-requests-badge
              className="motion-badge-enter absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 flex items-center justify-center rounded-full bg-crimson text-void font-mono font-bold text-[10px] leading-none"
            >
              {incomingRequests.length > 9 ? "9+" : incomingRequests.length}
            </span>
          )}
        </Link>

        <Link
          to="/profile"
          aria-label="Profile"
          aria-current={isProfileActive ? "page" : undefined}
          title="Profile"
          className={navItemClass(isProfileActive)}
        >
          <User className="w-5 h-5" aria-hidden="true" />
        </Link>
      </nav>

      {/* Divider */}
      <div className="w-8 h-px bg-rim my-1" role="separator" />

      {/* Up to 5 recent or online friends */}
      {railFriends.length > 0 && (
        <div
          aria-label="Recent and online friends"
          className="flex flex-col items-center gap-3 overflow-y-auto py-1 scrollbar-none"
        >
          {railFriends.map((friend) => {
            const isSelected = isChatsActive && selectedUser?._id === friend._id;
            return (
              <button
                key={friend._id}
                type="button"
                data-rail-friend={friend._id}
                data-rail-online={friend.isOnline ? "true" : "false"}
                onClick={() => handleSelectFriend(friend)}
                aria-label={`Open chat with ${friend.fullName}${
                  friend.isOnline ? " (online)" : " (offline)"
                }`}
                title={`${friend.fullName}${friend.isOnline ? " · Online" : ""}`}
                className={`rounded-full cursor-pointer transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  isSelected ? "scale-105" : ""
                }`}
              >
                <span
                  className={
                    friend.isOnline ? "orbit-ring-online" : "orbit-ring-offline"
                  }
                >
                  {friend.profilePic ? (
                    <img
                      src={friend.profilePic}
                      alt={friend.fullName}
                      className="w-9 h-9 rounded-full object-cover bg-surface block"
                    />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-surface text-violet-300 flex items-center justify-center font-bold text-xs">
                      {friend.fullName?.charAt(0)?.toUpperCase() || "U"}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
};

export default OrbitRail;
