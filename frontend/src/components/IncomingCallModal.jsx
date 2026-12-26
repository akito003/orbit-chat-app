import { useEffect } from "react";
import { Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";

const IncomingCallModal = () => {
  const status = useCallStore((s) => s.status);
  const mode = useCallStore((s) => s.mode);
  const peer = useCallStore((s) => s.peer);
  const acceptCall = useCallStore((s) => s.acceptCall);
  const declineCall = useCallStore((s) => s.declineCall);

  const isOpen = status === CALL_STATES.INCOMING_RINGING && Boolean(peer);
  const isVideo = mode === "video";

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        declineCall();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, declineCall]);

  if (!isOpen) return null;

  return (
    <div
      className="motion-overlay-enter fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="incoming-call-title"
    >
      <div className="motion-panel-enter w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl text-center space-y-5">
        <div className="relative mx-auto w-20 h-20 flex items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-emerald-500/20 animate-ping" />
          {peer.profilePic ? (
            <img
              src={peer.profilePic}
              alt={peer.fullName}
              className="relative w-20 h-20 rounded-full object-cover border-2 border-emerald-500/50"
            />
          ) : (
            <div className="relative w-20 h-20 rounded-full bg-indigo-600/25 text-indigo-300 border-2 border-emerald-500/50 flex items-center justify-center text-2xl font-bold">
              {peer.fullName?.charAt(0)?.toUpperCase() || "U"}
            </div>
          )}
        </div>

        <div className="space-y-1">
          <h2
            id="incoming-call-title"
            className="text-lg font-semibold text-zinc-100 truncate"
          >
            {peer.fullName}
          </h2>
          <p className="text-xs font-medium text-emerald-400">
            {isVideo ? "Incoming video call" : "Incoming voice call..."}
          </p>
        </div>

        <div className="flex items-center justify-center gap-6 pt-2">
          <button
            type="button"
            onClick={declineCall}
            aria-label={isVideo ? "Decline video call" : "Decline voice call"}
            className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-600/25 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-400"
          >
            <PhoneOff className="w-6 h-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => acceptCall({ withCamera: true })}
            aria-label={isVideo ? "Accept video call" : "Accept voice call"}
            autoFocus
            className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shadow-lg shadow-emerald-600/25 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-400"
          >
            {isVideo ? (
              <Video className="w-6 h-6" aria-hidden="true" />
            ) : (
              <Phone className="w-6 h-6" aria-hidden="true" />
            )}
          </button>
        </div>

        {isVideo && (
          <button
            type="button"
            onClick={() => acceptCall({ withCamera: false })}
            aria-label="Answer with camera off"
            className="mx-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-medium text-zinc-200 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-400"
          >
            <VideoOff className="w-3.5 h-3.5" aria-hidden="true" />
            Answer with camera off
          </button>
        )}
      </div>
    </div>
  );
};

export default IncomingCallModal;
