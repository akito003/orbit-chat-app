import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animate } from "animejs";
import { sortUsersByActivity, useChatStore } from "../store/useChatStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { SidebarSkeleton } from "./SkeletonLoader.jsx";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  MessageSquare,
  Phone,
  PhoneMissed,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react";
import NewChatModal from "./NewChatModal.jsx";
import FriendRequestsModal from "./FriendRequestsModal.jsx";
import { TUESDAY_USER } from "../store/useAiStore.js";
import { getCallSidebarPreview } from "../lib/callMessage.js";
import { formatConversationTime } from "../lib/utils.js";

function renderLastMessagePreview(lastMsg, emptyLabel, authUserId = null) {
  if (!lastMsg) {
    return <span className="text-muted/70 italic">{emptyLabel}</span>;
  }
  const callPreview = getCallSidebarPreview(lastMsg, { authUserId });
  if (callPreview) {
    const CallIcon =
      callPreview.mode === "video"
        ? Video
        : callPreview.isMissed
        ? PhoneMissed
        : Phone;
    return (
      <span
        className={`inline-flex items-center gap-1 ${
          callPreview.isMissed ? "text-danger" : "text-muted"
        }`}
      >
        <CallIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{callPreview.label}</span>
      </span>
    );
  }
  if (lastMsg.image && !lastMsg.text) {
    return (
      <span className="inline-flex items-center gap-1 text-muted">
        <span>📷</span>
        <span>Photo</span>
      </span>
    );
  }
  if (lastMsg.video && !lastMsg.text) {
    return (
      <span className="inline-flex items-center gap-1 text-muted">
        <span>🎥</span>
        <span>Video</span>
      </span>
    );
  }
  return (
    lastMsg.text ||
    (lastMsg.image ? "📷 Photo" : lastMsg.video ? "🎥 Video" : "")
  );
}

const ConversationRow = ({
  user,
  isSelected,
  isOnline,
  allowPresence,
  unreadCount,
  lastMsg,
  emptyLabel,
  authUserId,
  onSelect,
}) => (
  <button
    type="button"
    onClick={() => onSelect(user)}
    data-conversation-row={user._id}
    className={`motion-row-enter w-full p-2.5 sm:p-3 flex items-center gap-3 transition-colors duration-200 relative text-left group cursor-pointer active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet ${
      isSelected
        ? "bg-violet/15"
        : "hover:bg-surface/80"
    }`}
    title={user.fullName}
  >
    <div className="relative mx-auto md:mx-auto lg:mx-0 shrink-0">
      {user.profilePic ? (
        <img
          src={user.profilePic}
          alt={user.fullName}
          className="w-11 h-11 object-cover rounded-full border border-rim"
        />
      ) : (
        <div className="w-11 h-11 rounded-full bg-violet/15 text-violet-300 border border-violet/25 flex items-center justify-center font-bold text-sm">
          {user.fullName?.charAt(0)?.toUpperCase() || "U"}
        </div>
      )}
      {allowPresence && isOnline && (
        <span className="absolute bottom-0 right-0 w-3 h-3 bg-success rounded-full ring-2 ring-void" />
      )}
      {unreadCount > 0 && (
        <span className="motion-badge-enter hidden md:flex lg:hidden absolute -top-1 -right-1 min-w-4 h-4 px-1 items-center justify-center rounded-full bg-crimson text-void font-bold text-[9px] shadow-sm">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      )}
    </div>

    <div className="block md:hidden lg:block text-left min-w-0 flex-1">
      <div className="flex items-center justify-between gap-1 mb-0.5">
        <span
          className={`font-medium text-sm truncate ${
            unreadCount > 0 ? "text-text font-semibold" : "text-text/90"
          }`}
        >
          {user.fullName}
        </span>
        {lastMsg?.createdAt && (
          <span
            className={`text-[11px] font-mono shrink-0 ${
              unreadCount > 0 ? "text-corona font-medium" : "text-muted"
            }`}
          >
            {formatConversationTime(lastMsg.createdAt)}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between gap-1">
        <p
          className={`text-xs truncate max-w-[155px] ${
            unreadCount > 0 ? "text-text font-medium" : "text-muted"
          }`}
        >
          {renderLastMessagePreview(lastMsg, emptyLabel, authUserId)}
        </p>

        {unreadCount > 0 && (
          <span className="motion-badge-enter shrink-0 min-w-5 h-5 px-1.5 flex items-center justify-center rounded-full bg-crimson text-void font-bold text-[10px] shadow-sm">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </div>
    </div>

    <span
      aria-hidden="true"
      className={`pointer-events-none absolute right-0 top-1/2 h-8 w-0.5 -translate-y-1/2 rounded-full bg-violet transition-opacity duration-200 ${
        isSelected ? "opacity-100" : "opacity-0"
      }`}
    />
  </button>
);

const Sidebar = () => {
  const {
    getUsers,
    users,
    selectedUser,
    setSelectedUser,
    isUsersLoading,
    unreadCounts,
  } = useChatStore();
  const { authUser, onlineUsers } = useAuthStore();
  const {
    friends,
    incomingRequests,
    outgoingRequests,
    isLoading: isFriendsLoading,
    actionLoading,
    respondToFriendRequest,
    cancelFriendRequest,
  } = useFriendStore();

  const [showOnlineOnly, setShowOnlineOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDiscoverOpen, setIsDiscoverOpen] = useState(false);
  const [isRequestsOpen, setIsRequestsOpen] = useState(false);
  const [isRequestsExpanded, setIsRequestsExpanded] = useState(true);
  const scrollAreaRef = useRef(null);
  const previousRowsRef = useRef(new Map());
  const flipAnimationsRef = useRef(new Map());
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    getUsers();
  }, [getUsers]);

  const { friendsList, dmOnlyConversations, onlineFriendCount } = useMemo(() => {
    const dmMap = new Map(users.map((u) => [u._id, u]));
    const friendIds = new Set(friends.map((f) => f._id));
    const lowerQuery = searchQuery.toLowerCase();

    const mergedFriends = sortUsersByActivity(
      friends.map((friend) => ({
        ...friend,
        lastMessage: dmMap.get(friend._id)?.lastMessage || null,
      }))
    );

    const onlineCount = mergedFriends.filter((f) =>
      onlineUsers.includes(f._id)
    ).length;

    const visibleFriends = mergedFriends
      .filter((f) => (showOnlineOnly ? onlineUsers.includes(f._id) : true))
      .filter((f) => (f.fullName || "").toLowerCase().includes(lowerQuery));

    // Only show historical non-friend DM conversations under Direct Messages to avoid duplicates
    const visibleDms = showOnlineOnly
      ? []
      : users
          .filter((u) => !friendIds.has(u._id))
          .filter((u) => (u.fullName || "").toLowerCase().includes(lowerQuery));

    return {
      friendsList: visibleFriends,
      dmOnlyConversations: visibleDms,
      onlineFriendCount: onlineCount,
    };
  }, [users, friends, onlineUsers, showOnlineOnly, searchQuery]);

  const conversationRowSignature = `${friendsList
    .map((friend) => friend._id)
    .join("|")}::${dmOnlyConversations.map((user) => user._id).join("|")}`;

  useLayoutEffect(() => {
    const container = scrollAreaRef.current;
    if (!container) return;

    const rows = Array.from(
      container.querySelectorAll("[data-conversation-row]")
    );
    const nextPositions = new Map();
    for (const row of rows) {
      nextPositions.set(row.dataset.conversationRow, {
        top: row.offsetTop,
        visible: row.offsetWidth > 0,
      });
    }

    if (reducedMotion) {
      for (const animation of flipAnimationsRef.current.values()) {
        animation?.revert?.();
      }
      flipAnimationsRef.current.clear();
    } else {
      for (const row of rows) {
        const id = row.dataset.conversationRow;
        const previous = previousRowsRef.current.get(id);
        const next = nextPositions.get(id);
        if (!previous?.visible || !next?.visible) continue;

        const deltaY = previous.top - next.top;
        if (Math.abs(deltaY) < 0.5) continue;

        flipAnimationsRef.current.get(id)?.revert?.();
        const animation = animate(row, {
          translateY: [deltaY, 0],
          duration: 280,
          ease: "outQuart",
          onComplete: () => {
            if (flipAnimationsRef.current.get(id) === animation) {
              flipAnimationsRef.current.delete(id);
              row.style.transform = "";
            }
          },
        });
        flipAnimationsRef.current.set(id, animation);
      }
    }

    previousRowsRef.current = nextPositions;
  }, [conversationRowSignature, reducedMotion]);

  useEffect(() => {
    const animations = flipAnimationsRef.current;
    return () => {
      for (const animation of animations.values()) {
        animation?.cancel?.();
      }
      animations.clear();
    };
  }, []);

  if (isUsersLoading && isFriendsLoading && friends.length === 0 && users.length === 0) {
    return <SidebarSkeleton />;
  }

  const totalPendingRequests = incomingRequests.length + outgoingRequests.length;

  return (
    <aside className="h-full w-full md:w-20 lg:w-72 border-r border-rim flex flex-col bg-void/40">
      {/* Header */}
      <div className="border-b border-rim w-full p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Users className="w-5 h-5 text-violet-300 shrink-0" />
            <span className="font-semibold text-text inline md:hidden lg:inline text-sm truncate">
              Messages
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsRequestsOpen(true)}
              className="relative p-1.5 rounded-lg text-muted hover:text-violet-300 hover:bg-surface transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="Friend Requests"
              aria-label="Open Friend Requests"
            >
              <UserCheck className="w-4 h-4" />
              {incomingRequests.length > 0 && (
                <span className="motion-badge-enter absolute -top-1 -right-1 min-w-4 h-4 px-1 flex items-center justify-center rounded-full bg-crimson text-void font-bold text-[9px]">
                  {incomingRequests.length > 9 ? "9+" : incomingRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsDiscoverOpen(true)}
              className="p-1.5 rounded-lg text-muted hover:text-violet-300 hover:bg-surface transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="Discover People"
              aria-label="Discover People"
            >
              <UserPlus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative block md:hidden lg:block">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder="Filter friends & chats..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-surface border border-rim rounded-lg text-xs text-text placeholder:text-muted/75 focus:outline-none focus:border-violet transition-colors"
          />
        </div>

        {/* Online filter toggle */}
        <div className="flex md:hidden lg:flex items-center justify-between pt-0.5">
          <label className="cursor-pointer flex items-center gap-2 text-xs text-muted select-none">
            <input
              type="checkbox"
              checked={showOnlineOnly}
              onChange={(e) => setShowOnlineOnly(e.target.checked)}
              className="w-3.5 h-3.5 rounded bg-surface border-rim text-violet focus:ring-0 focus:ring-offset-0 cursor-pointer accent-violet"
            />
            <span>Show online only</span>
          </label>
          <span className="text-[11px] text-muted font-mono">
            ({onlineFriendCount} online)
          </span>
        </div>
      </div>

      {/* Scrollable Sections */}
      <div
        ref={scrollAreaRef}
        className="overflow-y-auto w-full py-2 flex-1 scrollbar-thin scrollbar-thumb-rim"
      >
        {/* Tuesday AI Companion (separate section) */}
        <div className="px-2 mb-2">
          <button
            type="button"
            onClick={() => setSelectedUser(TUESDAY_USER)}
            data-conversation-row={TUESDAY_USER._id}
            className={`motion-row-enter w-full p-2.5 rounded-xl flex items-center gap-3 transition-colors relative text-left group cursor-pointer active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet ${
              selectedUser?._id === TUESDAY_USER._id
                ? "bg-outgoing border border-violet/45"
                : "hover:bg-surface/80 border border-transparent"
            }`}
            title="Tuesday"
          >
            <div className="relative mx-auto md:mx-auto lg:mx-0 shrink-0">
              <div className="w-11 h-11 rounded-full eclipse-ring flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-corona rounded-full ring-2 ring-void" />
            </div>

            <div className="block md:hidden lg:block text-left min-w-0 flex-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-text">
                  Tuesday
                </span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase bg-violet/20 text-violet-300 border border-violet/35">
                  AI
                </span>
              </div>
              <p className="text-xs text-muted truncate">Active</p>
            </div>
          </button>
        </div>

        {/* 1. FRIENDS SECTION */}
        <div className="flex md:hidden lg:flex items-center gap-2 px-4 py-1.5 mt-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
            Friends
          </span>
          <span className="text-[10px] font-mono text-muted/70">
            ({friends.length})
          </span>
          <div className="flex-1 h-px bg-rim" />
        </div>

        {friendsList.map((friend) => (
          <ConversationRow
            key={friend._id}
            user={friend}
            isSelected={selectedUser?._id === friend._id}
            isOnline={onlineUsers.includes(friend._id)}
            allowPresence={true}
            unreadCount={unreadCounts?.[friend._id] || 0}
            lastMsg={friend.lastMessage}
            emptyLabel={
              onlineUsers.includes(friend._id)
                ? "Online · Say hello"
                : "Friend · Tap to chat"
            }
            authUserId={authUser?._id || null}
            onSelect={setSelectedUser}
          />
        ))}

        {friendsList.length === 0 && (
          <div className="block md:hidden lg:block text-center text-muted py-5 px-4 text-xs space-y-2">
            <p>
              {friends.length === 0
                ? "No friends yet. Discover people to connect."
                : "No friends match the current filter."}
            </p>
            {friends.length === 0 && (
              <button
                type="button"
                onClick={() => setIsDiscoverOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet/15 border border-violet/35 text-violet-300 hover:bg-violet/25 transition-colors text-xs font-medium cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Discover People</span>
              </button>
            )}
          </div>
        )}

        {/* 2. DIRECT MESSAGES SECTION */}
        <div className="flex md:hidden lg:flex items-center gap-2 px-4 py-1.5 mt-2">
          <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
            Direct Messages
          </span>
          {dmOnlyConversations.length > 0 && (
            <span className="text-[10px] font-mono text-muted/70">
              ({dmOnlyConversations.length})
            </span>
          )}
          <div className="flex-1 h-px bg-rim" />
        </div>

        {dmOnlyConversations.map((user) => (
          <ConversationRow
            key={user._id}
            user={user}
            isSelected={selectedUser?._id === user._id}
            isOnline={false}
            allowPresence={false}
            unreadCount={unreadCounts?.[user._id] || 0}
            lastMsg={user.lastMessage}
            emptyLabel="Conversation history"
            authUserId={authUser?._id || null}
            onSelect={setSelectedUser}
          />
        ))}

        {dmOnlyConversations.length === 0 && (
          <div className="block md:hidden lg:block px-4 py-2.5 text-[11px] text-muted/80 flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>
              {users.length > 0
                ? "Active friend chats appear above"
                : "No past direct messages"}
            </span>
          </div>
        )}

        {/* 3. FRIEND REQUESTS SECTION (Compact & Expandable) */}
        <div className="block md:hidden lg:block mt-2">
          <div className="flex items-center justify-between px-4 py-1.5">
            <button
              type="button"
              onClick={() => setIsRequestsExpanded((prev) => !prev)}
              aria-expanded={isRequestsExpanded}
              aria-controls="sidebar-friend-requests"
              className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-muted hover:text-text transition-colors cursor-pointer"
            >
              {isRequestsExpanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
              <span>Friend Requests</span>
              {incomingRequests.length > 0 && (
                <span className="motion-badge-enter px-1.5 py-0.2 rounded-full bg-crimson text-void text-[9px] font-bold">
                  {incomingRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsRequestsOpen(true)}
              className="text-[10px] font-mono text-violet-300 hover:text-text cursor-pointer"
            >
              View all
            </button>
          </div>

          <div
            id="sidebar-friend-requests"
            className="motion-collapse px-2"
            data-open={isRequestsExpanded ? "true" : "false"}
            aria-hidden={!isRequestsExpanded}
            inert={!isRequestsExpanded}
          >
            <div className="motion-collapse__inner">
              <div className="space-y-1.5">
                {totalPendingRequests === 0 ? (
                <p className="px-2 py-2 text-[11px] text-muted/80">
                  No pending requests
                </p>
                ) : (
                  <>
                    {incomingRequests.map((req) => {
                    const reqId = req.requestId || req._id;
                    const user = req.user || {};
                    const isBusy = Boolean(actionLoading[`respond:${reqId}`]);

                    return (
                      <div
                        key={reqId}
                        className="p-2 rounded-xl bg-surface/90 border border-rim flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-violet/15 text-violet-300 border border-violet/25 flex items-center justify-center font-bold text-xs shrink-0">
                            {user.fullName?.charAt(0)?.toUpperCase() || "U"}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-text truncate">
                              {user.fullName}
                            </p>
                            <p className="text-[10px] text-violet-300">
                              Incoming request
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => respondToFriendRequest(reqId, "accept")}
                            className="p-1.5 rounded-lg bg-success/20 hover:bg-success/35 text-success transition-colors disabled:opacity-50 cursor-pointer"
                            title="Accept"
                            aria-label={`Accept request from ${user.fullName}`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => respondToFriendRequest(reqId, "reject")}
                            className="p-1.5 rounded-lg bg-void/70 hover:bg-danger/20 text-muted hover:text-danger transition-colors disabled:opacity-50 cursor-pointer"
                            title="Reject"
                            aria-label={`Reject request from ${user.fullName}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                    {outgoingRequests.map((req) => {
                    const reqId = req.requestId || req._id;
                    const user = req.user || {};
                    const isBusy = Boolean(actionLoading[`cancel:${user._id}`]);

                    return (
                      <div
                        key={reqId}
                        className="p-2 rounded-xl bg-surface/60 border border-rim flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-void/70 text-text border border-rim flex items-center justify-center font-bold text-xs shrink-0">
                            {user.fullName?.charAt(0)?.toUpperCase() || "U"}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-text truncate">
                              {user.fullName}
                            </p>
                            <p className="text-[10px] text-muted flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" />
                              <span>Request Sent</span>
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => cancelFriendRequest(user._id)}
                          className="p-1.5 rounded-lg bg-void/70 hover:bg-void text-muted hover:text-text transition-colors disabled:opacity-50 cursor-pointer"
                          title="Cancel request"
                          aria-label={`Cancel request to ${user.fullName}`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                          ) : (
                            <X className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <NewChatModal
        isOpen={isDiscoverOpen}
        onClose={() => setIsDiscoverOpen(false)}
      />

      <FriendRequestsModal
        isOpen={isRequestsOpen}
        onClose={() => setIsRequestsOpen(false)}
      />
    </aside>
  );
};

export default Sidebar;
