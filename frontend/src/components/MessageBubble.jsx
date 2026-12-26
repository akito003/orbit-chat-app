import { useEffect, useRef } from "react";
import { formatMessageTime } from "../lib/utils.js";
import { getReceiptStatus } from "../lib/receiptStatus.js";
import { getCallMessageDisplay, isCallMessage } from "../lib/callMessage.js";
import { useAuthStore } from "../store/useAuthStore.js";
import { useFriendStore } from "../store/useFriendStore.js";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";
import {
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
    className: "text-zinc-500",
  },
  delivered: {
    label: "Delivered",
    Icon: CheckCheck,
    className: "text-zinc-400",
  },
  seen: {
    label: "Seen",
    Icon: CheckCheck,
    className: "text-sky-400",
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
  default: "text-zinc-100 border-zinc-700/60 bg-zinc-900/90",
  missed: "text-rose-300 border-rose-500/30 bg-rose-950/30",
  muted: "text-zinc-300 border-zinc-700/60 bg-zinc-900/80",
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
        className={`inline-flex items-center gap-3 px-3.5 py-2 rounded-2xl border shadow-sm ${
          CALL_TONE_CLASSES[tone] || CALL_TONE_CLASSES.default
        }`}
      >
        <span
          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
            tone === "missed"
              ? "bg-rose-500/20 text-rose-300"
              : "bg-zinc-800 text-zinc-200"
          }`}
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
        </span>

        <div className="min-w-0">
          <p className="text-xs font-medium leading-tight">{label}</p>
          <p className="text-[10px] text-zinc-500 font-mono mt-0.5">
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
            className="ml-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-indigo-600/20 border border-indigo-500/30 text-indigo-300 hover:bg-indigo-600/30 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-indigo-600/20 shrink-0"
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
}) => {
  const bubbleRef = useRef(null);
  const callEntry = isCallMessage(message);
  const textContent = message?.content || message?.text || "";
  const receiptStatus = callEntry
    ? null
    : getReceiptStatus(message, {
        isOwn,
        isAi: Boolean(selectedUser?.isAi),
        selectedUser,
      });
  const receiptMeta = receiptStatus ? RECEIPT_META[receiptStatus] : null;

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
      className={`flex items-end gap-2.5 mb-3 ${
        animateOnMount ? "motion-message-enter" : ""
      } ${
        isOwn ? "justify-end" : "justify-start"
      }`.trim()}
    >
      {/* Received avatar */}
      {!isOwn && (
        <div className="shrink-0 mb-1">
          {selectedUser.isAi ? (
            <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-violet-600 via-indigo-600 to-fuchsia-500 flex items-center justify-center shadow-sm">
              <Sparkles className="w-3.5 h-3.5 text-white" />
            </div>
          ) : selectedUser.profilePic ? (
            <img
              src={selectedUser.profilePic}
              alt={selectedUser.fullName}
              className="w-7 h-7 rounded-full object-cover border border-zinc-800"
            />
          ) : (
            <div className="w-7 h-7 rounded-full bg-indigo-600/20 text-indigo-300 border border-indigo-500/20 flex items-center justify-center font-bold text-xs">
              {selectedUser.fullName?.charAt(0)?.toUpperCase() || "U"}
            </div>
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
          className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words shadow-sm ${
            isOwn
              ? "bg-indigo-600 text-white rounded-br-xs"
              : selectedUser.isAi
              ? "bg-zinc-800/95 text-zinc-100 rounded-bl-xs border border-violet-500/30 shadow-violet-950/10"
              : "bg-zinc-800/90 text-zinc-100 rounded-bl-xs border border-zinc-700/40"
          }`}
        >
          {message.image && (
            <div className="mb-2 overflow-hidden rounded-xl">
              <img
                src={message.image}
                alt="Attachment"
                className="max-h-60 w-full object-cover rounded-xl cursor-pointer hover:opacity-95 transition-opacity"
                onClick={() =>
                  window.open(message.image, "_blank", "noopener,noreferrer")
                }
              />
            </div>
          )}
          {message.video && (
            <div className="mb-2 overflow-hidden rounded-xl">
              <video
                src={message.video}
                controls
                playsInline
                preload="metadata"
                className="max-h-72 w-full rounded-xl bg-black"
              />
            </div>
          )}
          {textContent && <p className="whitespace-pre-wrap">{textContent}</p>}
        </div>

        {/* Timestamp & Receipt Status */}
        <div className="flex items-center gap-1 mt-1 px-1">
          <span className="text-[10px] text-zinc-500 font-mono">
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
      </div>
    </div>
  );
};

export default MessageBubble;
