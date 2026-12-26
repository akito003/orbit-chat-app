import { useState } from "react";
import { useChatStore } from "../store/useChatStore.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useAiStore } from "../store/useAiStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";
import ModalDialog from "./ModalDialog.jsx";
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

const ChatHeader = () => {
  const { selectedUser, setSelectedUser } = useChatStore();
  const { onlineUsers } = useAuthStore();
  const { clearAiHistory } = useAiStore();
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
  const isFriend = !isAi && friends.some((f) => f._id === selectedUser?._id);
  const isOnline = isFriend && onlineUsers.includes(selectedUser?._id);
  const canVoiceCall =
    isFriend &&
    isOnline &&
    (callStatus === CALL_STATES.IDLE || callStatus === CALL_STATES.ENDED);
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

  return (
    <div className="p-3.5 border-b border-rim bg-void/40">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {/* Mobile back arrow */}
          <button
            type="button"
            onClick={() => setSelectedUser(null)}
            aria-label="Back to chats"
            title="Back to chats"
            className="md:hidden min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-muted hover:text-text hover:bg-surface transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          {/* Avatar */}
          <div className="relative shrink-0">
            {isAi ? (
              <div className="w-10 h-10 rounded-full eclipse-ring flex items-center justify-center shadow-md">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
            ) : selectedUser.profilePic ? (
              <img
                src={selectedUser.profilePic}
                alt={selectedUser.fullName}
                className="w-10 h-10 object-cover rounded-full border border-rim"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-violet/15 text-violet-300 border border-violet/30 flex items-center justify-center font-bold text-sm">
                {selectedUser.fullName?.charAt(0)?.toUpperCase() || "U"}
              </div>
            )}
            {!isAi && isFriend && isOnline && (
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-success rounded-full ring-2 ring-void" />
            )}
            {isAi && (
              <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-corona rounded-full ring-2 ring-void" />
            )}
          </div>

          {/* User info */}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-text text-sm leading-tight truncate">
                {selectedUser.fullName}
              </h3>
              {isAi && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tracking-wide uppercase bg-violet/20 text-violet-300 border border-violet/35">
                  AI
                </span>
              )}
            </div>
            <p className="text-xs text-muted">
              {isAi ? (
                <span className="text-muted">Active</span>
              ) : !isFriend ? (
                <span className="text-muted">Not connected · History only</span>
              ) : isOnline ? (
                <span className="text-success font-medium">Online</span>
              ) : (
                "Offline"
              )}
            </p>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 shrink-0">
          {isAi ? (
            <button
              type="button"
              onClick={handleClearAi}
              className="p-2 text-muted hover:text-danger hover:bg-danger/10 rounded-lg transition-colors flex items-center gap-1.5 text-xs font-medium cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              title="Clear chat"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">Clear Chat</span>
            </button>
          ) : isFriend ? (
            <>
              <button
                type="button"
                disabled={!canVoiceCall}
                onClick={() => startVoiceCall(selectedUser)}
                className="p-2 text-muted hover:text-violet-300 hover:bg-surface rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-muted disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                title={
                  !isOnline
                    ? "User is offline"
                    : !canVoiceCall
                    ? "Call already in progress"
                    : "Voice call"
                }
                aria-label="Voice call"
              >
                <Phone className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!canVoiceCall}
                onClick={() => startVideoCall(selectedUser)}
                className="p-2 text-muted hover:text-violet-300 hover:bg-surface rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:text-muted disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
                title={
                  !isOnline
                    ? "User is offline"
                    : !canVoiceCall
                    ? "Call already in progress"
                    : "Video call"
                }
                aria-label="Video call"
              >
                <Video className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsUnfriendModalOpen(true)}
                className="p-2 text-muted hover:text-danger hover:bg-danger/10 rounded-lg transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                title="Remove friend"
                aria-label="Remove friend"
              >
                <UserMinus className="w-4 h-4" />
              </button>
            </>
          ) : incomingReq ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                respondToFriendRequest(incomingReq.requestId || incomingReq._id, "accept")
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-success hover:bg-success/90 text-void text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Accept Request</span>
            </button>
          ) : outgoingReq ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => cancelFriendRequest(selectedUser._id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface hover:bg-violet/15 border border-rim text-text text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
              title="Cancel outgoing request"
            >
              <Clock className="w-3.5 h-3.5 text-muted" />
              <span>Request Sent</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => sendFriendRequest(selectedUser._id)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet/15 hover:bg-violet/25 border border-violet/35 text-violet-300 text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              <span>Add Friend</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSelectedUser(null)}
            className="p-2 text-muted hover:text-text hover:bg-surface rounded-lg transition-colors ml-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            title="Close chat"
            aria-label="Close chat"
          >
            <X className="w-4 h-4" />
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
              className="p-1 rounded-lg text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer"
              aria-label="Close confirmation"
            >
              <X className="w-4 h-4" />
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
              className="px-3 py-1.5 rounded-lg bg-void/70 hover:bg-void border border-rim text-xs font-medium text-text transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleConfirmUnfriend}
              className="px-3 py-1.5 rounded-lg bg-danger hover:bg-danger/90 text-xs font-medium text-void transition-colors disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
            >
              {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />}
              <span>Remove Friend</span>
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
};

export default ChatHeader;
