import { useEffect, useRef, useState } from "react";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { APP_NAME } from "../lib/brand.js";
import {
  AlertCircle,
  Check,
  Clock,
  Loader2,
  MessageSquare,
  Search,
  UserPlus,
  UserX,
  X,
} from "lucide-react";

const DiscoverPeoplePanel = ({
  isActive = true,
  autoFocus = false,
  onMessageFriend,
  listClassName = "",
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef(null);

  const { onlineUsers } = useAuthStore();
  const {
    discoverResults,
    discoverUsers,
    sendFriendRequest,
    respondToFriendRequest,
    cancelFriendRequest,
    isDiscoverLoading,
    actionLoading,
    error,
  } = useFriendStore();

  useEffect(() => {
    if (isActive && autoFocus) {
      const id = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 30);
      return () => clearTimeout(id);
    }
  }, [isActive, autoFocus]);

  // Debounced user discovery (runs initial discovery immediately when active)
  useEffect(() => {
    if (!isActive) return;

    const delay = searchQuery.trim() ? 250 : 0;
    const timeoutId = setTimeout(() => {
      discoverUsers(searchQuery);
    }, delay);

    return () => clearTimeout(timeoutId);
  }, [searchQuery, isActive, discoverUsers]);

  return (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Search Input Bar */}
      <div className="p-3 border-b border-rim bg-void/40">
        <div className="relative">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            type="text"
            aria-label="Search people by name"
            placeholder="Search people by name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[44px] pl-9 pr-10 py-2 bg-surface border border-rim rounded-xl text-sm text-text placeholder:text-muted/75 focus:outline-none focus:border-violet transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-muted hover:text-text cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="Clear search"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Results / Loading / Error / Empty States */}
      <div
        className={`flex-1 overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-rim min-h-[200px] ${listClassName}`.trim()}
      >
        {isDiscoverLoading ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted gap-2">
            <Loader2
              className="w-6 h-6 text-violet animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            <span className="text-xs font-mono">Discovering people...</span>
          </div>
        ) : error && discoverResults.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center px-4">
            <div className="w-12 h-12 rounded-2xl bg-danger/10 border border-danger/25 flex items-center justify-center mb-3">
              <AlertCircle className="w-6 h-6 text-danger" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-text">Unable to load people</p>
            <p className="text-xs text-muted mt-1 max-w-xs">{error}</p>
            <button
              type="button"
              onClick={() => discoverUsers(searchQuery)}
              className="mt-3 min-h-[40px] px-3.5 py-1.5 rounded-lg bg-void/70 hover:bg-void border border-rim text-xs font-medium text-text transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              Try Again
            </button>
          </div>
        ) : discoverResults.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-muted text-center px-4">
            <div className="w-12 h-12 rounded-2xl bg-void/60 border border-rim flex items-center justify-center mb-3">
              <UserX className="w-6 h-6 text-muted" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-text">
              {searchQuery.trim() ? "No people found" : "No other users found"}
            </p>
            <p className="text-xs text-muted mt-1 max-w-xs">
              {searchQuery.trim()
                ? `No user matching "${searchQuery}" was found. Try a different name.`
                : `Other registered ${APP_NAME} users will appear here so you can connect.`}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="px-2 py-1 text-[11px] font-mono text-muted uppercase tracking-wider">
              {discoverResults.length}{" "}
              {discoverResults.length === 1 ? "Person" : "People"}
            </div>
            {discoverResults.map((user) => {
              const isAccepted = user.relationshipState === "accepted";
              const isAuthorizedOnline =
                isAccepted &&
                (Boolean(user.isOnline) || onlineUsers.includes(user._id));
              const isBusy = Boolean(
                actionLoading[`send:${user._id}`] ||
                  actionLoading[`cancel:${user._id}`] ||
                  (user.requestId &&
                    actionLoading[`respond:${user.requestId}`])
              );

              return (
                <div
                  key={user._id}
                  className="w-full p-2.5 rounded-xl flex items-center gap-3 hover:bg-void/50 transition-colors"
                >
                  {/* Avatar with presence ring */}
                  <div className="relative shrink-0">
                    <div
                      className={
                        isAuthorizedOnline
                          ? "orbit-ring-online"
                          : "orbit-ring-offline"
                      }
                    >
                      {user.profilePic ? (
                        <img
                          src={user.profilePic}
                          alt={user.fullName}
                          className="w-10 h-10 object-cover rounded-full bg-surface"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-surface text-violet-300 flex items-center justify-center font-bold text-sm">
                          {user.fullName?.charAt(0)?.toUpperCase() || "U"}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Details */}
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm text-text truncate">
                      {user.fullName}
                    </p>
                    <p className="text-[11px] text-muted">
                      {isAccepted
                        ? isAuthorizedOnline
                          ? "Friend · Online"
                          : "Friend · Offline"
                        : user.relationshipState === "pending_sent"
                        ? "Outgoing request pending"
                        : user.relationshipState === "pending_received"
                        ? "Sent you a friend request"
                        : "Not connected"}
                    </p>
                  </div>

                  {/* Relationship-aware Action */}
                  <div className="shrink-0 flex items-center gap-1.5">
                    {isAccepted ? (
                      <button
                        type="button"
                        onClick={() => onMessageFriend?.(user)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-button hover:bg-violet text-white text-xs font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Message</span>
                      </button>
                    ) : user.relationshipState === "pending_sent" ? (
                      <div className="flex items-center gap-1">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-void/70 border border-rim text-text text-xs font-medium">
                          <Clock className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                          <span>Request Sent</span>
                        </span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => cancelFriendRequest(user._id)}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-muted hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                          title="Cancel request"
                          aria-label={`Cancel friend request to ${user.fullName}`}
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
                    ) : user.relationshipState === "pending_received" ? (
                      <button
                        type="button"
                        disabled={isBusy || !user.requestId}
                        onClick={() =>
                          respondToFriendRequest(user.requestId, "accept")
                        }
                        className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-success hover:bg-success/90 text-void text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"
                      >
                        {isBusy ? (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Accept Request</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => sendFriendRequest(user._id)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet/15 hover:bg-violet/25 border border-violet/35 text-violet-300 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                      >
                        {isBusy ? (
                          <Loader2
                            className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none"
                            aria-hidden="true"
                          />
                        ) : (
                          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Add Friend</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default DiscoverPeoplePanel;
