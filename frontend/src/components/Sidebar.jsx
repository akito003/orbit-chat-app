import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { animate } from "animejs";
import { sortUsersByActivity, useChatStore } from "../store/useChatStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { staggerList } from "../lib/motion.js";
import {
  CHAT_FILTER_TABS,
  filterConversations,
  getNextFilterTab,
} from "../lib/homeShell.js";
import { SidebarSkeleton } from "./SkeletonLoader.jsx";
import {
  Ban,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Phone,
  PhoneMissed,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  Video,
  X,
} from "lucide-react";
import NewChatModal from "./NewChatModal.jsx";
import FriendRequestsModal from "./FriendRequestsModal.jsx";
import StatusChip from "./StatusChip.jsx";
import { TUESDAY_USER } from "../store/useAiStore.js";
import { getCallSidebarPreview } from "../lib/callMessage.js";
import { formatConversationTime } from "../lib/utils.js";

function renderLastMessagePreview(lastMsg, emptyLabel, authUserId = null) {
  if (!lastMsg) {
    return <span className="text-muted/70 italic">{emptyLabel}</span>;
  }
  if (lastMsg.deletedAt) {
    return (
      <span className="inline-flex items-center gap-1 text-muted italic">
        <Ban className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Message deleted</span>
      </span>
    );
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
        <Camera className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Photo</span>
      </span>
    );
  }
  if (lastMsg.video && !lastMsg.text) {
    return (
      <span className="inline-flex items-center gap-1 text-muted">
        <Video className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Video</span>
      </span>
    );
  }
  if (lastMsg.text) {
    return lastMsg.text;
  }
  if (lastMsg.image) {
    return (
      <span className="inline-flex items-center gap-1 text-muted">
        <Camera className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Photo</span>
      </span>
    );
  }
  if (lastMsg.video) {
    return (
      <span className="inline-flex items-center gap-1 text-muted">
        <Video className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>Video</span>
      </span>
    );
  }
  return "";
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
    className={`w-full px-3 py-2.5 flex items-center gap-3 transition-colors duration-200 relative text-left rounded-xl cursor-pointer active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet ${
      isSelected
        ? "bg-violet/15 border border-violet/35"
        : "hover:bg-surface/85 border border-transparent"
    }`}
    title={user.fullName}
  >
    <div className="relative shrink-0">
      <div
        className={
          allowPresence && isOnline
            ? "orbit-ring-online"
            : "orbit-ring-offline"
        }
      >
        {user.profilePic ? (
          <img
            src={user.profilePic}
            alt={user.fullName}
            className="w-10 h-10 object-cover rounded-full bg-surface block"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-surface text-violet-300 flex items-center justify-center font-bold text-sm">
            {user.fullName?.charAt(0)?.toUpperCase() || "U"}
          </div>
        )}
      </div>
    </div>

    <div className="text-left min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-sm truncate ${
            unreadCount > 0 ? "text-text font-semibold" : "text-text/90 font-medium"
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

      {/* Status chip slot under name */}
      <div data-status-slot className="empty:hidden mt-0.5 min-w-0">
        {allowPresence && user.status ? (
          <StatusChip status={user.status} compact />
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 mt-0.5">
        <p
          className={`text-xs truncate min-w-0 ${
            unreadCount > 0 ? "text-text font-medium" : "text-muted"
          }`}
        >
          {renderLastMessagePreview(lastMsg, emptyLabel, authUserId)}
        </p>

        {unreadCount > 0 && (
          <span
            data-unread-chip
            className="motion-badge-enter shrink-0 min-w-5 h-5 px-1.5 flex items-center justify-center rounded-full bg-crimson text-void font-mono font-bold text-[10px] leading-none"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </div>
    </div>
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

  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isDiscoverOpen, setIsDiscoverOpen] = useState(false);
  const [isRequestsOpen, setIsRequestsOpen] = useState(false);
  const [isRequestsExpanded, setIsRequestsExpanded] = useState(true);

  const tabListRef = useRef(null);
  const tabPillRef = useRef(null);
  const tabButtonRefs = useRef(new Map());
  const scrollAreaRef = useRef(null);
  const previousRowsRef = useRef(new Map());
  const flipAnimationsRef = useRef(new Map());
  const pillAnimRef = useRef(null);
  const listEnterAnimRef = useRef(null);
  const prevTabForEnterRef = useRef(activeTab);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    getUsers();
  }, [getUsers]);

  const { friendsList, dmOnlyConversations, onlineFriendCount, totalUnreadCount } =
    useMemo(() => {
      const dmMap = new Map(users.map((u) => [u._id, u]));
      const friendIds = new Set(friends.map((f) => f._id));

      const mergedFriends = sortUsersByActivity(
        friends.map((friend) => ({
          ...friend,
          lastMessage: dmMap.get(friend._id)?.lastMessage || null,
        }))
      );

      const onlineCount = mergedFriends.filter((f) =>
        onlineUsers.includes(f._id)
      ).length;

      const visibleFriends = filterConversations(mergedFriends, {
        tab: activeTab,
        query: searchQuery,
        onlineUsers,
        unreadCounts,
        isFriendList: true,
      });

      // Only show historical non-friend DM conversations under Direct Messages to avoid duplicates
      const nonFriendDms = users.filter((u) => !friendIds.has(u._id));
      const visibleDms = filterConversations(nonFriendDms, {
        tab: activeTab,
        query: searchQuery,
        onlineUsers,
        unreadCounts,
        isFriendList: false,
      });

      let unreadSum = 0;
      for (const value of Object.values(unreadCounts || {})) {
        const n = Number(value);
        if (Number.isFinite(n) && n > 0) unreadSum += n;
      }

      return {
        friendsList: visibleFriends,
        dmOnlyConversations: visibleDms,
        onlineFriendCount: onlineCount,
        totalUnreadCount: unreadSum,
      };
    }, [users, friends, onlineUsers, unreadCounts, activeTab, searchQuery]);

  // Sliding pill animation on the All / Unread / Online tab switcher
  useLayoutEffect(() => {
    const pill = tabPillRef.current;
    const activeBtn = tabButtonRefs.current.get(activeTab);
    if (!pill || !activeBtn) return;

    const targetX = activeBtn.offsetLeft;
    const targetWidth = activeBtn.offsetWidth;

    pillAnimRef.current?.cancel?.();

    if (reducedMotion || !pill.dataset.initialized) {
      pill.style.transform = `translate3d(${targetX}px, 0, 0)`;
      pill.style.width = `${targetWidth}px`;
      pill.dataset.initialized = "true";
      return;
    }

    pillAnimRef.current = animate(pill, {
      translateX: targetX,
      width: targetWidth,
      duration: 240,
      ease: "outQuart",
    });
  }, [activeTab, reducedMotion]);

  // Gentle staggered entrance when switching filter tabs
  useLayoutEffect(() => {
    const container = scrollAreaRef.current;
    if (!container) return;

    const tabChanged = prevTabForEnterRef.current !== activeTab;
    prevTabForEnterRef.current = activeTab;
    if (!tabChanged || reducedMotion) return;

    const rows = container.querySelectorAll("[data-conversation-row]");
    if (rows.length === 0) return;

    listEnterAnimRef.current?.cancel?.();
    listEnterAnimRef.current = staggerList(rows, {
      distance: 8,
      duration: 260,
      step: 28,
      start: 0,
      reducedMotion,
    });
  }, [activeTab, reducedMotion]);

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
      pillAnimRef.current?.cancel?.();
      listEnterAnimRef.current?.cancel?.();
      for (const animation of animations.values()) {
        animation?.cancel?.();
      }
      animations.clear();
    };
  }, []);

  const handleTabKeyDown = (event) => {
    const nextTab = getNextFilterTab(activeTab, event.key);
    if (!nextTab) return;
    event.preventDefault();
    setActiveTab(nextTab);
    tabButtonRefs.current.get(nextTab)?.focus();
  };

  if (
    isUsersLoading &&
    isFriendsLoading &&
    friends.length === 0 &&
    users.length === 0
  ) {
    return <SidebarSkeleton />;
  }

  const totalPendingRequests = incomingRequests.length + outgoingRequests.length;
  const showTuesday = activeTab === "all" &&
    (!searchQuery.trim() || "tuesday".includes(searchQuery.trim().toLowerCase()));

  return (
    <aside
      aria-label="Chats panel"
      className="h-full w-full md:w-[280px] lg:w-[340px] border-r border-rim flex flex-col bg-void/40 shrink-0"
    >
      {/* Header */}
      <div className="border-b border-rim w-full p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-display font-bold text-lg text-text tracking-tight truncate">
              Chats
            </h1>
            {onlineFriendCount > 0 && (
              <span className="font-mono text-[11px] text-muted shrink-0">
                {onlineFriendCount} online
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setIsRequestsOpen(true)}
              className="relative min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-muted hover:text-text hover:bg-surface border border-transparent hover:border-rim transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="Friend Requests"
              aria-label="Open Friend Requests"
            >
              <UserCheck className="w-4 h-4" aria-hidden="true" />
              {incomingRequests.length > 0 && (
                <span className="motion-badge-enter absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 flex items-center justify-center rounded-full bg-crimson text-void font-mono font-bold text-[9px] leading-none">
                  {incomingRequests.length > 9 ? "9+" : incomingRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsDiscoverOpen(true)}
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl bg-violet-button hover:bg-violet text-white shadow-hard transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="New chat"
              aria-label="New chat"
            >
              <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Search chats and friends"
            placeholder="Search chats & friends..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[40px] pl-9 pr-8 py-1.5 bg-surface border border-rim rounded-xl text-xs text-text placeholder:text-muted/75 focus:outline-none focus:border-violet transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-muted hover:text-text cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Sliding pill tab switcher (All / Unread / Online) */}
        <div
          ref={tabListRef}
          role="tablist"
          aria-label="Filter conversations"
          onKeyDown={handleTabKeyDown}
          className="relative grid grid-cols-3 rounded-xl bg-surface border border-rim p-1"
        >
          <span
            ref={tabPillRef}
            aria-hidden="true"
            data-tab-pill
            className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-violet-button shadow-sm"
          />
          {CHAT_FILTER_TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            const badgeCount =
              tab.id === "unread"
                ? totalUnreadCount
                : tab.id === "online"
                ? onlineFriendCount
                : 0;
            return (
              <button
                key={tab.id}
                ref={(node) => {
                  if (node) tabButtonRefs.current.set(tab.id, node);
                  else tabButtonRefs.current.delete(tab.id);
                }}
                type="button"
                role="tab"
                id={`chat-filter-tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls="chat-filter-tabpanel"
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                className={`relative z-10 min-h-[34px] rounded-lg px-2 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet ${
                  isSelected ? "text-white" : "text-muted hover:text-text"
                }`}
              >
                <span>{tab.label}</span>
                {badgeCount > 0 && (
                  <span
                    className={`font-mono text-[10px] leading-none px-1.5 py-0.5 rounded-full ${
                      tab.id === "unread"
                        ? "bg-crimson text-void font-bold"
                        : isSelected
                        ? "bg-white/20 text-white"
                        : "bg-void/70 text-muted"
                    }`}
                  >
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Sections */}
      <div
        id="chat-filter-tabpanel"
        role="tabpanel"
        aria-labelledby={`chat-filter-tab-${activeTab}`}
        ref={scrollAreaRef}
        className="overflow-y-auto w-full px-2 py-2 pb-28 md:pb-3 flex-1 space-y-1 scrollbar-thin scrollbar-thumb-rim"
      >
        {/* Tuesday AI Companion (separate section) */}
        {showTuesday && (
          <div className="mb-2">
            <button
              type="button"
              onClick={() => setSelectedUser(TUESDAY_USER)}
              data-conversation-row={TUESDAY_USER._id}
              className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 transition-colors relative text-left cursor-pointer active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet ${
                selectedUser?._id === TUESDAY_USER._id
                  ? "bg-outgoing border border-violet/45"
                  : "hover:bg-surface/85 border border-transparent"
              }`}
              title="Tuesday"
            >
              <div className="relative shrink-0">
                <div className="orbit-ring-online">
                  <div className="w-10 h-10 rounded-full bg-surface flex items-center justify-center">
                    <Sparkles className="w-5 h-5 text-violet-300" aria-hidden="true" />
                  </div>
                </div>
              </div>

              <div className="text-left min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-text">
                    Tuesday
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase bg-violet/20 text-violet-300 border border-violet/35">
                    AI
                  </span>
                </div>
                <div data-status-slot aria-hidden="true" className="empty:hidden mt-0.5" />
                <p className="text-xs text-muted truncate mt-0.5">Active</p>
              </div>
            </button>
          </div>
        )}

        {/* 1. FRIENDS SECTION */}
        <div className="flex items-center gap-2 px-2 py-1.5 mt-1">
          <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
            Friends
          </span>
          <span className="text-[10px] font-mono text-muted/70">
            ({friendsList.length})
          </span>
          <div className="flex-1 h-px bg-rim" />
        </div>

        <div className="space-y-0.5">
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
        </div>

        {friendsList.length === 0 && (
          <div className="text-center text-muted py-5 px-3 text-xs space-y-2">
            <p>
              {friends.length === 0
                ? "No friends yet. Discover people to connect."
                : activeTab === "unread"
                ? "No unread friend messages."
                : activeTab === "online"
                ? "No friends online right now."
                : "No friends match your search."}
            </p>
            {friends.length === 0 && (
              <button
                type="button"
                onClick={() => setIsDiscoverOpen(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet/15 border border-violet/35 text-violet-300 hover:bg-violet/25 transition-colors text-xs font-medium cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Discover People</span>
              </button>
            )}
          </div>
        )}

        {/* 2. DIRECT MESSAGES SECTION */}
        {(activeTab !== "online" || dmOnlyConversations.length > 0) && (
          <>
            <div className="flex items-center gap-2 px-2 py-1.5 mt-2">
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

            <div className="space-y-0.5">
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
            </div>

            {dmOnlyConversations.length === 0 && activeTab === "all" && (
              <div className="px-2 py-2.5 text-[11px] text-muted/80 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {users.length > 0
                    ? "Active friend chats appear above"
                    : "No past direct messages"}
                </span>
              </div>
            )}
          </>
        )}

        {/* 3. FRIEND REQUESTS SECTION (always visible across mobile, tablet, desktop) */}
        <div className="mt-2 pt-1">
          <div className="flex items-center justify-between px-2 py-1.5">
            <button
              type="button"
              onClick={() => setIsRequestsExpanded((prev) => !prev)}
              aria-expanded={isRequestsExpanded}
              aria-controls="sidebar-friend-requests"
              className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-muted hover:text-text transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded"
            >
              {isRequestsExpanded ? (
                <ChevronDown className="w-3 h-3" aria-hidden="true" />
              ) : (
                <ChevronRight className="w-3 h-3" aria-hidden="true" />
              )}
              <span>Friend Requests</span>
              {incomingRequests.length > 0 && (
                <span className="motion-badge-enter px-1.5 py-0.5 rounded-full bg-crimson text-void text-[9px] font-bold leading-none">
                  {incomingRequests.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsRequestsOpen(true)}
              className="text-[10px] font-mono text-violet-300 hover:text-text cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded"
            >
              View all
            </button>
          </div>

          <div
            id="sidebar-friend-requests"
            className="motion-collapse"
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
                              onClick={() =>
                                respondToFriendRequest(reqId, "accept")
                              }
                              className="p-1.5 rounded-lg bg-success/20 hover:bg-success/35 text-success transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"
                              title="Accept"
                              aria-label={`Accept request from ${user.fullName}`}
                            >
                              {isBusy ? (
                                <Loader2
                                  className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                respondToFriendRequest(reqId, "reject")
                              }
                              className="p-1.5 rounded-lg bg-void/70 hover:bg-danger/20 text-muted hover:text-danger transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                              title="Reject"
                              aria-label={`Reject request from ${user.fullName}`}
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {outgoingRequests.map((req) => {
                      const reqId = req.requestId || req._id;
                      const user = req.user || {};
                      const isBusy = Boolean(
                        actionLoading[`cancel:${user._id}`]
                      );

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
                                <Clock className="w-2.5 h-2.5" aria-hidden="true" />
                                <span>Request Sent</span>
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => cancelFriendRequest(user._id)}
                            className="p-1.5 rounded-lg bg-void/70 hover:bg-void text-muted hover:text-text transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                            title="Cancel request"
                            aria-label={`Cancel request to ${user.fullName}`}
                          >
                            {isBusy ? (
                              <Loader2
                                className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                                aria-hidden="true"
                              />
                            ) : (
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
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
