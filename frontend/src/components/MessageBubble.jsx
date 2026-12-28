import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { formatMessageTime } from "../lib/utils.js";
import { getReceiptStatus } from "../lib/receiptStatus.js";
import { getCallMessageDisplay, isCallMessage } from "../lib/callMessage.js";
import { getBubbleCornerClasses } from "../lib/chatBubbles.js";
import {
  canCopyMessage,
  canDeleteForEveryone,
  formatReplyPreviewText,
  getCopyableMessageText,
  isMessageDeletedForEveryone,
} from "../lib/messageActions.js";
import ModalDialog from "./ModalDialog.jsx";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";
import {
  AlertCircle,
  Ban,
  Check,
  CheckCheck,
  Copy,
  CornerUpLeft,
  MoreHorizontal,
  Phone,
  PhoneMissed,
  PhoneOff,
  Sparkles,
  Trash2,
  Video,
  VideoOff,
  X,
} from "lucide-react";

const RECEIPT_META = {
  sent: {
    label: "Sent",
    Icon: Check,
    className: "text-muted",
  },
  delivered: {
    label: "Delivered",
    Icon: CheckCheck,
    className: "text-text/75",
  },
  seen: {
    label: "Seen",
    Icon: CheckCheck,
    className: "text-violet-300",
  },
};

const CALL_ICON_MAP = {
  phone: Phone,
  missed: PhoneMissed,
  off: PhoneOff,
  video: Video,
  video_off: VideoOff,
};

const CALL_TONE_CLASSES = {
  default: "text-text bubble-glass",
  missed: "text-danger border border-danger/40 bg-danger/10",
  muted: "text-muted bubble-glass",
};

const CallMessageBubble = ({
  message,
  isOwn,
  selectedUser,
  animateOnMount = false,
}) => {
  const onlineUsers = useAuthStore((s) => s.onlineUsers);
  const friends = useFriendStore((s) => s.friends);
  const callStatus = useCallStore((s) => s.status);
  const startVoiceCall = useCallStore((s) => s.startVoiceCall);
  const startVideoCall = useCallStore((s) => s.startVideoCall);

  const { label, icon, tone, mode } = getCallMessageDisplay(message, { isOwn });
  const Icon = CALL_ICON_MAP[icon] || Phone;
  const isAi = Boolean(selectedUser?.isAi);
  const isFriend = !isAi && friends.some((f) => f._id === selectedUser?._id);
  const isOnline = isFriend && onlineUsers.includes(selectedUser?._id);
  const canCallBack =
    isFriend &&
    isOnline &&
    (callStatus === CALL_STATES.IDLE || callStatus === CALL_STATES.ENDED);
  const handleCallBack = () => {
    if (mode === "video") {
      startVideoCall(selectedUser);
    } else {
      startVoiceCall(selectedUser);
    }
  };

  return (
    <div
      className={`flex justify-center my-3 ${
        animateOnMount ? "motion-message-enter" : ""
      }`.trim()}
      data-message-type="call"
    >
      <div
        className={`inline-flex items-center gap-3 px-4 py-2.5 rounded-[22px] shadow-sm ${
          CALL_TONE_CLASSES[tone] || CALL_TONE_CLASSES.default
        }`}
      >
        <span
          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
            tone === "missed"
              ? "bg-danger/20 text-danger"
              : "bg-void/60 text-text border border-rim"
          }`}
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
        </span>

        <div className="min-w-0">
          <p className="text-xs font-medium leading-tight">{label}</p>
          <p className="text-[10px] text-muted font-mono mt-0.5">
            {formatMessageTime(message.createdAt)}
          </p>
        </div>

        {!isAi && selectedUser?._id && (
          <button
            type="button"
            disabled={!canCallBack}
            onClick={handleCallBack}
            aria-label="Call back"
            data-call-mode={mode}
            title={
              !isFriend
                ? "Connect as friends to call"
                : !isOnline
                ? "User is offline"
                : !canCallBack
                ? "Call already in progress"
                : "Call back"
            }
            className="ml-1 min-h-[34px] px-3 py-1 rounded-full text-[11px] font-medium bg-violet/15 border border-violet/35 text-violet-300 hover:bg-violet/25 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-violet/15 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            Call back
          </button>
        )}
      </div>
    </div>
  );
};

const LONG_PRESS_MS = 450;

const MessageBubble = ({
  message,
  isOwn,
  selectedUser,
  onRegisterVisibility,
  animateOnMount = false,
  groupPosition = "single",
  authUserId = null,
  isAi = false,
  onReply,
  onDelete,
  onJumpToMessage,
}) => {
  const bubbleRef = useRef(null);
  const menuContainerRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [pendingDeleteScope, setPendingDeleteScope] = useState(null); // null | "me" | "everyone"
  const [isDeleting, setIsDeleting] = useState(false);

  const callEntry = isCallMessage(message);
  const isDeleted = isMessageDeletedForEveryone(message);
  const textContent = isDeleted ? "" : message?.content || message?.text || "";
  const isMediaOnly = !isDeleted && Boolean((message?.image || message?.video) && !textContent);
  const isFailed = Boolean(message?.failed || message?.status === "failed" || message?.error);
  const errorMessage =
    typeof message?.error === "string" && message.error.trim()
      ? message.error
      : "Failed to send";

  const showActions = !isAi && !isFailed && Boolean(message?._id);
  const allowCopy = canCopyMessage(message);
  const allowReply = !isAi && !isDeleted && !callEntry && Boolean(onReply);
  const allowDeleteEveryone =
    !isAi && canDeleteForEveryone(message, { authUserId });

  const replyPreview = message?.replyPreview || null;
  const replyTargetId = message?.replyTo || replyPreview?._id || null;
  const showReplyPreview = !isAi && !isDeleted && Boolean(replyTargetId);
  const replySenderLabel =
    replyPreview?.senderId && authUserId && replyPreview.senderId === authUserId
      ? "You"
      : selectedUser?.fullName || "Contact";

  const receiptStatus = callEntry || isFailed || isDeleted
    ? null
    : getReceiptStatus(message, {
        isOwn,
        isAi: Boolean(selectedUser?.isAi || isAi),
        selectedUser,
      });
  const receiptMeta = receiptStatus ? RECEIPT_META[receiptStatus] : null;

  const isClusterEnd = groupPosition === "single" || groupPosition === "last";
  const showAvatar = !isOwn && isClusterEnd;
  const cornerClasses = getBubbleCornerClasses(groupPosition, isOwn);
  const spacingClass = isClusterEnd ? "mb-3" : "mb-1";

  useEffect(() => {
    const el = bubbleRef.current;
    const messageId = message?._id;
    if (callEntry || isDeleted || !onRegisterVisibility || !messageId || !el) return;

    onRegisterVisibility(messageId, el);
    return () => {
      onRegisterVisibility(messageId, null);
    };
  }, [callEntry, isDeleted, message?._id, onRegisterVisibility]);

  useEffect(() => {
    if (!isMenuOpen) return;
    const onPointerDown = (event) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target)
      ) {
        setIsMenuOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isMenuOpen]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const handleTouchStart = () => {
    if (!showActions) return;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setIsMenuOpen(true);
    }, LONG_PRESS_MS);
  };

  const handleTouchEndOrCancel = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleCopy = async () => {
    const copyText = getCopyableMessageText(message);
    setIsMenuOpen(false);
    if (!copyText) return;
    try {
      await navigator.clipboard.writeText(copyText);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Unable to copy message");
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteScope || !onDelete || !message?._id || isDeleting) return;
    setIsDeleting(true);
    await onDelete(message._id, pendingDeleteScope);
    setIsDeleting(false);
    setPendingDeleteScope(null);
  };

  const actionMenuNode = showActions ? (
    <div
      ref={menuContainerRef}
      className={`relative shrink-0 self-center ${
        isMenuOpen ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
      } transition-opacity`}
    >
      <button
        type="button"
        onClick={() => setIsMenuOpen((prev) => !prev)}
        aria-label="Message actions"
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        data-message-actions-trigger
        className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full text-muted hover:text-text hover:bg-surface/90 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
      >
        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
      </button>

      {isMenuOpen && (
        <div
          role="menu"
          aria-label="Message options"
          data-message-actions-menu
          className={`absolute top-full mt-1 z-30 min-w-[180px] rounded-xl bg-surface border border-rim shadow-2xl py-1 ${
            isOwn ? "right-0" : "left-0"
          }`}
        >
          {allowReply && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                onReply(message);
              }}
              className="w-full min-h-[40px] px-3 py-2 flex items-center gap-2.5 text-xs font-medium text-text hover:bg-violet/15 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet"
            >
              <CornerUpLeft className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
              <span>Reply</span>
            </button>
          )}
          {allowCopy && (
            <button
              type="button"
              role="menuitem"
              onClick={handleCopy}
              className="w-full min-h-[40px] px-3 py-2 flex items-center gap-2.5 text-xs font-medium text-text hover:bg-violet/15 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet"
            >
              <Copy className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
              <span>Copy</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setIsMenuOpen(false);
              setPendingDeleteScope("me");
            }}
            className="w-full min-h-[40px] px-3 py-2 flex items-center gap-2.5 text-xs font-medium text-danger hover:bg-danger/10 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-danger"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Delete for me</span>
          </button>
          {allowDeleteEveryone && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setIsMenuOpen(false);
                setPendingDeleteScope("everyone");
              }}
              className="w-full min-h-[40px] px-3 py-2 flex items-center gap-2.5 text-xs font-medium text-danger hover:bg-danger/10 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-danger"
            >
              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete for everyone</span>
            </button>
          )}
        </div>
      )}
    </div>
  ) : null;

  const deleteConfirmModal = showActions ? (
    <ModalDialog
      isOpen={Boolean(pendingDeleteScope)}
      onClose={() => {
        if (!isDeleting) setPendingDeleteScope(null);
      }}
      labelledBy={`delete-msg-title-${message._id}`}
      maxWidthClass="max-w-sm"
    >
      <div className="bg-surface border border-rim rounded-2xl p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h3
            id={`delete-msg-title-${message._id}`}
            className="text-sm font-semibold text-text"
          >
            {pendingDeleteScope === "everyone"
              ? "Delete for everyone?"
              : "Delete for me?"}
          </h3>
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => setPendingDeleteScope(null)}
            aria-label="Close delete confirmation"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-muted hover:text-text hover:bg-void/60 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <p className="text-xs text-muted leading-relaxed">
          {pendingDeleteScope === "everyone"
            ? "This removes the message and any attached media for both participants."
            : "This hides the message only from your view. The other person can still see it."}
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => setPendingDeleteScope(null)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-void/70 hover:bg-void border border-rim text-xs font-medium text-text cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={handleConfirmDelete}
            data-confirm-delete-btn
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-danger hover:bg-danger/90 text-xs font-medium text-void cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
          >
            {isDeleting ? "Deleting..." : "Delete"}
          </button>
        </div>
      </div>
    </ModalDialog>
  ) : null;

  if (callEntry) {
    return (
      <>
        <div className="group flex items-center justify-center gap-1.5">
          <CallMessageBubble
            message={message}
            isOwn={isOwn}
            selectedUser={selectedUser}
            animateOnMount={animateOnMount}
          />
          {actionMenuNode}
        </div>
        {deleteConfirmModal}
      </>
    );
  }

  return (
    <div
      ref={bubbleRef}
      data-message-id={message?._id || undefined}
      data-group-position={groupPosition}
      data-message-deleted={isDeleted ? "true" : undefined}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEndOrCancel}
      onTouchCancel={handleTouchEndOrCancel}
      className={`group flex items-end gap-2 ${spacingClass} ${
        animateOnMount ? "motion-message-enter" : ""
      } ${isOwn ? "justify-end" : "justify-start"}`.trim()}
    >
      {/* Received avatar (shown on single / last bubble of a cluster; keeps alignment spacer on others) */}
      {!isOwn && (
        <div className="shrink-0 w-7 mb-1">
          {showAvatar ? (
            selectedUser.isAi ? (
              <div className="w-7 h-7 rounded-full eclipse-ring flex items-center justify-center shadow-sm">
                <Sparkles className="w-3.5 h-3.5 text-white" aria-hidden="true" />
              </div>
            ) : selectedUser.profilePic ? (
              <img
                src={selectedUser.profilePic}
                alt={selectedUser.fullName}
                className="w-7 h-7 rounded-full object-cover border border-rim"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-violet/15 text-violet-300 border border-violet/25 flex items-center justify-center font-bold text-xs">
                {selectedUser.fullName?.charAt(0)?.toUpperCase() || "U"}
              </div>
            )
          ) : (
            <span className="block w-7 h-7" aria-hidden="true" />
          )}
        </div>
      )}

      {isOwn && actionMenuNode}

      {/* Bubble Container */}
      <div
        className={`max-w-[80%] sm:max-w-[70%] md:max-w-[60%] flex flex-col ${
          isOwn ? "items-end" : "items-start"
        }`}
      >
        <div
          className={`${cornerClasses} ${
            isMediaOnly ? "p-1.5" : "px-4 py-2.5"
          } text-sm leading-relaxed break-words ${
            isDeleted
              ? "bg-surface/65 text-muted border border-rim italic"
              : isFailed
              ? "bg-danger/10 text-text border border-danger/45"
              : isOwn
              ? "bg-outgoing text-text border border-violet/45"
              : selectedUser.isAi
              ? "bubble-glass text-text border-violet/35"
              : "bubble-glass text-text"
          }`}
        >
          {showReplyPreview && (
            <button
              type="button"
              onClick={() => onJumpToMessage?.(replyTargetId)}
              data-reply-quote
              className="mb-2 w-full rounded-xl bg-void/45 border-l-2 border-violet px-2.5 py-1.5 text-left hover:bg-void/65 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
            >
              <span className="block font-mono text-[10px] font-medium text-violet-300 truncate">
                {replySenderLabel}
              </span>
              <span
                className={`block text-[11px] truncate ${
                  replyPreview?.deleted ? "italic text-muted" : "text-muted"
                }`}
              >
                {formatReplyPreviewText(replyPreview)}
              </span>
            </button>
          )}

          {isDeleted ? (
            <p className="inline-flex items-center gap-1.5 text-xs text-muted italic">
              <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Message deleted</span>
            </p>
          ) : (
            <>
              {message.image && (
                <div className={`${textContent ? "mb-2" : ""} overflow-hidden ${cornerClasses}`}>
                  <img
                    src={message.image}
                    alt="Attachment"
                    className={`max-h-60 w-full object-cover ${cornerClasses} cursor-pointer hover:opacity-95 transition-opacity block`}
                    onClick={() =>
                      window.open(message.image, "_blank", "noopener,noreferrer")
                    }
                  />
                </div>
              )}
              {message.video && (
                <div className={`${textContent ? "mb-2" : ""} overflow-hidden ${cornerClasses}`}>
                  <video
                    src={message.video}
                    controls
                    playsInline
                    preload="metadata"
                    className={`max-h-72 w-full ${cornerClasses} bg-void block`}
                  />
                </div>
              )}
              {textContent && (
                <p className={`whitespace-pre-wrap ${isMediaOnly ? "px-2.5 pb-1" : ""}`}>
                  {textContent}
                </p>
              )}
            </>
          )}
        </div>

        {/* Failed error state (danger token + icon + text, never crimson) */}
        {isFailed && (
          <div
            role="alert"
            data-message-error
            className="flex items-center gap-1 mt-1 px-1 text-[11px] font-mono text-danger"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Timestamp & Receipt Status (JetBrains Mono, muted) */}
        {isClusterEnd && (
          <div className="flex items-center gap-1 mt-1 px-1">
            <span className="text-[10px] text-muted font-mono">
              {formatMessageTime(message.createdAt)}
            </span>
            {receiptMeta && (
              <span
                title={receiptMeta.label}
                aria-label={receiptMeta.label}
                data-receipt-status={receiptStatus}
                className={`inline-flex items-center ${receiptMeta.className}`}
              >
                <receiptMeta.Icon className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            )}
          </div>
        )}
      </div>

      {!isOwn && actionMenuNode}
      {deleteConfirmModal}
    </div>
  );
};

export default MessageBubble;
