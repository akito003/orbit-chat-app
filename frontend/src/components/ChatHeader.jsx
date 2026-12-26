import { useState } from "react";
import { useChatStore } from "../store/useChatStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useAiStore } from "../store/useAiStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";
import { getChatHeaderStatus } from "../lib/chatBubbles.js";
import ModalDialog from "./ModalDialog.jsx";
import StatusChip from "./StatusChip.jsx";
import {
  ArrowLeft,
  Check,
  Clock,
  Loader2,
  Phone,
  RotateCcw,
  Sparkles,
  UserMinus,
  UserPlus,
  Video,
  X,
} from "lucide-react";

const STATUS_TONE_CLASS = {
  success: "text-success",
  violet: "text-violet-300",
  muted: "text-muted",
};

const ChatHeader = () => {
  const { selectedUser, setSelectedUser, typingUsers } = useChatStore();
  const { onlineUsers } = useAuthStore();
  const { clearAiHistory, isAiLoading } = useAiStore();
  const callStatus = useCallStore((s) => s.status);
  const startVoiceCall = useCallStore((s) => s.startVoiceCall);
  const startVideoCall = useCallStore((s) => s.startVideoCall);
  const {
    friends,
    incomingRequests,
    outgoingRequests,
    sendFriendRequest,
    respondToFriendRequest,
    cancelFriendRequest,
    removeFriend,
    actionLoading,
  } = useFriendStore();

  const [isUnfriendModalOpen, setIsUnfriendModalOpen] = useState(false);

  const isAi = selectedUser?.isAi;
  const matchedFriend = !isAi
    ? friends.find((f) => f._id === selectedUser?._id) || null
    : null;
  const isFriend = Boolean(matchedFriend);
  const activeStatus = isFriend
    ? matchedFriend?.status ?? selectedUser?.status ?? null
    : null;
  const isOnline = isFriend && onlineUsers.includes(selectedUser?._id);
  const isTyping = Boolean(
    isAi
      ? isAiLoading
      : isFriend && selectedUser?._id && typingUsers?.[selectedUser._id] === true
  );
  const canVoiceCall =
    isFriend &&
    isOnline &&
    (callStatus === CALL_STATES.IDLE || callStatus === CALL_STATES.ENDED);
  const headerStatus = getChatHeaderStatus({
    isAi: Boolean(isAi),
    isFriend,
    isOnline,
    isTyping,
  });

  const incomingReq = !isAi
    ? incomingRequests.find((r) => r.user?._id === selectedUser?._id)
    : null;
  const outgoingReq = !isAi
    ? outgoingRequests.find((r) => r.user?._id === selectedUser?._id)
    : null;

  const handleClearAi = async () => {
    if (window.confirm("Are you sure you want to clear this conversation?")) {
      await clearAiHistory();
    }
  };

  const handleConfirmUnfriend = async () => {
    if (!selectedUser?._id) return;
    await removeFriend(selectedUser._id);
    setIsUnfriendModalOpen(false);
  };

  const isBusy = Boolean(
    selectedUser?._id &&
      (actionLoading[`remove:${selectedUser._id}`] ||
        actionLoading[`send:${selectedUser._id}`] ||
        actionLoading[`cancel:${selectedUser._id}`] ||
        (incomingReq && actionLoading[`respond:${incomingReq.requestId || incomingReq._id}`]))
  );

  const ghostIconButtonClass =
    "min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-transparent text-muted hover:text-text hover:bg-surface hover:border-rim transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-muted disabled:hover:bg-transparent disabled:hover:border-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet";

  return (
    <header className="px-3 sm:px-4 py-2.5 border-b border-rim bg-void/45 shrink-0">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {/* Mobile back arrow */}
          <button
            type="button"
            onClick={() => setSelectedUser(null)}
            aria-label="Back to chats"
            title="Back to chats"
            className="md:hidden min-w-[44px] min-h-[44px] -ml-1 flex items-center justify-center rounded-xl border border-rim bg-surface/80 text-text hover:bg-surface transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          {/* Avatar with rotating Eclipse ring when friend is online */}
          <div className="relative shrink-0">
            <div
              className={
                isAi || (isFriend && isOnline)
                  ? "orbit-ring-online"
                  : "orbit-ring-offline"
              }
            >
              {isAi ? (
                <div className="w-10 h-10 rounded-full bg-surface flex items-center justify-center">
                  <Sparkles className="w-5 h-5 text-violet-300" aria-hidden="true" />
                </div>
              ) : selectedUser.profilePic ? (
                <img
                  src={selectedUser.profilePic}
                  alt={selectedUser.fullName}
                  className="w-10 h-10 object-cover rounded-full bg-surface block"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-surface text-violet-300 flex items-center justify-center font-bold text-sm">
                  {selectedUser.fullName?.charAt(0)?.toUpperCase() || "U"}
                </div>
              )}
            </div>
          </div>

          {/* User info (display name + lowercase mono status line) */}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display font-semibold text-text text-base leading-tight truncate">
                {selectedUser.fullName}
              </h2>
              {isAi && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold tracking-wide uppercase bg-violet/20 text-violet-300 border border-violet/35">
                  AI
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-0.5 min-w-0 flex-wrap">
              <p
                data-header-status
                className={`font-mono text-[11px] leading-tight shrink-0 ${
                  STATUS_TONE_CLASS[headerStatus.tone] || STATUS_TONE_CLASS.muted
                }`}
              >
                {headerStatus.text}
              </p>
              {isFriend && activeStatus && (
                <StatusChip status={activeStatus} compact />
              )}
            </div>
          </div>
        </div>

        {/* Actions (ghost icon buttons with >=44px targets) */}
        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {isAi ? (
            <button
              type="button"
              onClick={handleClearAi}
              className="min-h-[44px] px-3 text-muted hover:text-danger hover:bg-danger/10 rounded-xl transition-colors flex items-center gap-1.5 text-xs font-medium cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="Clear chat"
              aria-label="Clear chat"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Clear Chat</span>
            </button>
          ) : isFriend ? (
            <>
              <button
                type="button"
                disabled={!canVoiceCall}
                onClick={() => startVoiceCall(selectedUser)}
                className={ghostIconButtonClass}
                title={
                  !isOnline
                    ? "User is offline"
                    : !canVoiceCall
                    ? "Call already in progress"
                    : "Voice call"
                }
                aria-label="Voice call"
              >
                <Phone className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={!canVoiceCall}
                onClick={() => startVideoCall(selectedUser)}
                className={ghostIconButtonClass}
                title={
                  !isOnline
                    ? "User is offline"
                    : !canVoiceCall
                    ? "Call already in progress"
                    : "Video call"
                }
                aria-label="Video call"
              >
                <Video className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsUnfriendModalOpen(true)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-transparent text-muted hover:text-danger hover:bg-danger/10 hover:border-danger/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                title="Remove friend"
                aria-label="Remove friend"
              >
                <UserMinus className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          ) : incomingReq ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                respondToFriendRequest(incomingReq.requestId || incomingReq._id, "accept")
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 rounded-xl bg-success hover:bg-success/90 text-void text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Accept Request</span>
            </button>
          ) : outgoingReq ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => cancelFriendRequest(selectedUser._id)}
              className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface hover:bg-violet/15 border border-rim text-text text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="Cancel outgoing request"
            >
              <Clock className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              <span>Request Sent</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => sendFriendRequest(selectedUser._id)}
              className="inline-flex min-h-[40px] items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet/15 hover:bg-violet/25 border border-violet/35 text-violet-300 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Add Friend</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSelectedUser(null)}
            className="hidden md:flex min-w-[44px] min-h-[44px] items-center justify-center rounded-xl border border-transparent text-muted hover:text-text hover:bg-surface hover:border-rim transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            title="Close chat"
            aria-label="Close chat"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Confirmation dialog for unfriending */}
      <ModalDialog
        isOpen={isUnfriendModalOpen}
        onClose={() => setIsUnfriendModalOpen(false)}
        labelledBy="unfriend-dialog-title"
        maxWidthClass="max-w-sm"
      >
        <div className="bg-surface border border-rim rounded-2xl p-5 shadow-2xl space-y-4">
          <div className="flex items-start justify-between gap-3">
            <h1 id="unfriend-dialog-title" className="text-sm font-semibold text-text">
              Remove Friend
            </h1>
            <button
              type="button"
              onClick={() => setIsUnfriendModalOpen(false)}
              className="p-1.5 rounded-lg text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              aria-label="Close confirmation"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <p className="text-xs text-muted leading-relaxed">
            Remove <span className="text-text font-medium">{selectedUser?.fullName}</span> from your friends? Existing message history stays readable, and you can reconnect anytime to resume messaging.
          </p>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              autoFocus
              onClick={() => setIsUnfriendModalOpen(false)}
              className="px-3.5 py-2 rounded-xl bg-void/70 hover:bg-void border border-rim text-xs font-medium text-text transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleConfirmUnfriend}
              className="px-3.5 py-2 rounded-xl bg-danger hover:bg-danger/90 text-xs font-medium text-void transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
            >
              {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
              <span>Remove Friend</span>
            </button>
          </div>
        </div>
      </ModalDialog>
    </header>
  );
};

export default ChatHeader;
