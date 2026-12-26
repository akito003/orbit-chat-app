import { useEffect, useRef, useState } from "react";
import { useChatStore } from "../store/useChatStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import ModalDialog from "./ModalDialog.jsx";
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
  Users,
  X,
} from "lucide-react";

const NewChatModal = ({ isOpen, onClose }) => {
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef(null);

  const { startConversationWithUser } = useChatStore();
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

  const handleClose = () => {
    setSearchQuery("");
    onClose();
  };

  useEffect(() => {
    if (isOpen) {
      const id = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 30);
      return () => clearTimeout(id);
    }
  }, [isOpen]);

  // Debounced user discovery (runs initial discovery immediately on open)
  useEffect(() => {
    if (!isOpen) return;

    const delay = searchQuery.trim() ? 250 : 0;
    const timeoutId = setTimeout(() => {
      discoverUsers(searchQuery);
    }, delay);

    return () => clearTimeout(timeoutId);
  }, [searchQuery, isOpen, discoverUsers]);

  const handleMessageFriend = (user) => {
    startConversationWithUser(user);
    handleClose();
  };

  return (
    <ModalDialog isOpen={isOpen} onClose={handleClose} labelledBy="discover-people-title">
      <div className="bg-surface border border-rim rounded-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Modal Header */}
        <div className="p-4 border-b border-rim flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet/15 border border-violet/30 flex items-center justify-center">
              <Users className="w-4 h-4 text-violet-300" />
            </div>
            <div>
              <h1 id="discover-people-title" className="text-sm font-semibold text-text">
                Discover People
              </h1>
              <p className="text-xs text-muted">
                Find people on {APP_NAME} and send friend requests
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer"
            title="Close"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input Bar */}
        <div className="p-3 border-b border-rim bg-void/40">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search people by name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-9 py-2 bg-surface border border-rim rounded-xl text-sm text-text placeholder:text-muted/75 focus:outline-none focus:border-violet transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-text p-0.5 cursor-pointer"
                title="Clear search"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Results / Loading / Error / Empty States */}
        <div className="flex-1 overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-rim min-h-[240px]">
          {isDiscoverLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted gap-2">
              <Loader2 className="w-6 h-6 text-violet animate-spin motion-reduce:animate-none" />
              <span className="text-xs font-mono">Discovering people...</span>
            </div>
          ) : error && discoverResults.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center px-4">
              <div className="w-12 h-12 rounded-2xl bg-danger/10 border border-danger/25 flex items-center justify-center mb-3">
                <AlertCircle className="w-6 h-6 text-danger" />
              </div>
              <p className="text-sm font-medium text-text">Unable to load people</p>
              <p className="text-xs text-muted mt-1 max-w-xs">{error}</p>
              <button
                type="button"
                onClick={() => discoverUsers(searchQuery)}
                className="mt-3 px-3 py-1.5 rounded-lg bg-void/70 hover:bg-void border border-rim text-xs font-medium text-text transition-colors cursor-pointer"
              >
                Try Again
              </button>
            </div>
          ) : discoverResults.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted text-center px-4">
              <div className="w-12 h-12 rounded-2xl bg-void/60 border border-rim flex items-center justify-center mb-3">
                <UserX className="w-6 h-6 text-muted" />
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
                  isAccepted && (Boolean(user.isOnline) || onlineUsers.includes(user._id));
                const isBusy = Boolean(
                  actionLoading[`send:${user._id}`] ||
                    actionLoading[`cancel:${user._id}`] ||
                    (user.requestId && actionLoading[`respond:${user.requestId}`])
                );

                return (
                  <div
                    key={user._id}
                    className="w-full p-2.5 rounded-xl flex items-center gap-3 hover:bg-void/50 transition-colors"
                  >
                    {/* Avatar */}
                    <div className="relative shrink-0">
                      {user.profilePic ? (
                        <img
                          src={user.profilePic}
                          alt={user.fullName}
                          className="w-10 h-10 object-cover rounded-full border border-rim"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-violet/15 text-violet-300 border border-violet/25 flex items-center justify-center font-bold text-sm">
                          {user.fullName?.charAt(0)?.toUpperCase() || "U"}
                        </div>
                      )}
                      {isAuthorizedOnline && (
                        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-success rounded-full ring-2 ring-surface" />
                      )}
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
                          onClick={() => handleMessageFriend(user)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-button hover:bg-violet text-white text-xs font-medium transition-colors cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Message</span>
                        </button>
                      ) : user.relationshipState === "pending_sent" ? (
                        <div className="flex items-center gap-1">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-void/70 border border-rim text-text text-xs font-medium">
                            <Clock className="w-3.5 h-3.5 text-muted" />
                            <span>Request Sent</span>
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => cancelFriendRequest(user._id)}
                            className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-50 cursor-pointer"
                            title="Cancel request"
                            aria-label={`Cancel friend request to ${user.fullName}`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                            ) : (
                              <X className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      ) : user.relationshipState === "pending_received" ? (
                        <button
                          type="button"
                          disabled={isBusy || !user.requestId}
                          onClick={() => respondToFriendRequest(user.requestId, "accept")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-success hover:bg-success/90 text-void text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>Accept Request</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => sendFriendRequest(user._id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet/15 hover:bg-violet/25 border border-violet/35 text-violet-300 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                          ) : (
                            <UserPlus className="w-3.5 h-3.5" />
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
    </ModalDialog>
  );
};

export default NewChatModal;
