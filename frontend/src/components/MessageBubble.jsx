import { useEffect, useRef } from "react";
import { formatMessageTime } from "../lib/utils.js";
import { getReceiptStatus } from "../lib/receiptStatus.js";
import { getCallMessageDisplay, isCallMessage } from "../lib/callMessage.js";
import { getBubbleCornerClasses } from "../lib/chatBubbles.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";
import {
  AlertCircle,
  Check,
  CheckCheck,
  Phone,
  PhoneMissed,
  PhoneOff,
  Sparkles,
  Video,
  VideoOff,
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

const MessageBubble = ({
  message,
  isOwn,
  selectedUser,
  onRegisterVisibility,
  animateOnMount = false,
  groupPosition = "single",
}) => {
  const bubbleRef = useRef(null);
  const callEntry = isCallMessage(message);
  const textContent = message?.content || message?.text || "";
  const isMediaOnly = Boolean((message?.image || message?.video) && !textContent);
  const isFailed = Boolean(message?.failed || message?.status === "failed" || message?.error);
  const errorMessage =
    typeof message?.error === "string" && message.error.trim()
      ? message.error
      : "Failed to send";

  const receiptStatus = callEntry || isFailed
    ? null
    : getReceiptStatus(message, {
        isOwn,
        isAi: Boolean(selectedUser?.isAi),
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
    if (callEntry || !onRegisterVisibility || !messageId || !el) return;

    onRegisterVisibility(messageId, el);
    return () => {
      onRegisterVisibility(messageId, null);
    };
  }, [callEntry, message?._id, onRegisterVisibility]);

  if (callEntry) {
    return (
      <CallMessageBubble
        message={message}
        isOwn={isOwn}
        selectedUser={selectedUser}
        animateOnMount={animateOnMount}
      />
    );
  }

  return (
    <div
      ref={bubbleRef}
      data-message-id={message?._id || undefined}
      data-group-position={groupPosition}
      className={`flex items-end gap-2.5 ${spacingClass} ${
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
            isFailed
              ? "bg-danger/10 text-text border border-danger/45"
              : isOwn
              ? "bg-outgoing text-text border border-violet/45"
              : selectedUser.isAi
              ? "bubble-glass text-text border-violet/35"
              : "bubble-glass text-text"
          }`}
        >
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
    </div>
  );
};

export default MessageBubble;
