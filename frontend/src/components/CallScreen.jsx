import { useEffect } from "react";
import { Mic, MicOff, PhoneOff, Volume2 } from "lucide-react";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";

function formatCallDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

const CallScreen = () => {
  const status = useCallStore((s) => s.status);
  const peer = useCallStore((s) => s.peer);
  const isMuted = useCallStore((s) => s.isMuted);
  const durationSeconds = useCallStore((s) => s.durationSeconds);
  const audioPlaybackBlocked = useCallStore((s) => s.audioPlaybackBlocked);
  const toggleMute = useCallStore((s) => s.toggleMute);
  const hangUp = useCallStore((s) => s.hangUp);
  const enableRemoteAudio = useCallStore((s) => s.enableRemoteAudio);

  const isVisible =
    status === CALL_STATES.OUTGOING_RINGING ||
    status === CALL_STATES.CONNECTING ||
    status === CALL_STATES.ACTIVE;

  useEffect(() => {
    if (!isVisible) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        hangUp();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isVisible, hangUp]);

  if (!isVisible || !peer) return null;

  const statusText =
    status === CALL_STATES.OUTGOING_RINGING
      ? "Calling..."
      : status === CALL_STATES.CONNECTING
      ? "Connecting..."
      : formatCallDuration(durationSeconds);

  const canMute =
    status === CALL_STATES.CONNECTING || status === CALL_STATES.ACTIVE;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/90 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="active-call-title"
    >
      <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/95 p-8 shadow-2xl text-center space-y-6">
        <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
          {(status === CALL_STATES.OUTGOING_RINGING ||
            status === CALL_STATES.CONNECTING) && (
            <span className="absolute inset-0 rounded-full bg-indigo-500/20 animate-ping" />
          )}
          {peer.profilePic ? (
            <img
              src={peer.profilePic}
              alt={peer.fullName}
              className="relative w-24 h-24 rounded-full object-cover border-2 border-indigo-500/40"
            />
          ) : (
            <div className="relative w-24 h-24 rounded-full bg-indigo-600/25 text-indigo-300 border-2 border-indigo-500/40 flex items-center justify-center text-3xl font-bold">
              {peer.fullName?.charAt(0)?.toUpperCase() || "U"}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <h2
            id="active-call-title"
            className="text-xl font-semibold text-zinc-100 truncate"
          >
            {peer.fullName}
          </h2>
          <p
            className={`text-sm font-mono ${
              status === CALL_STATES.ACTIVE ? "text-emerald-400" : "text-zinc-400"
            }`}
            aria-live="polite"
          >
            {statusText}
          </p>
        </div>

        {audioPlaybackBlocked &&
          (status === CALL_STATES.CONNECTING || status === CALL_STATES.ACTIVE) && (
            <button
              type="button"
              onClick={enableRemoteAudio}
              aria-label="Tap to enable audio"
              className="mx-auto inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/15 px-4 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              Tap to enable audio
            </button>
          )}

        <div className="flex items-center justify-center gap-5 pt-2">
          <button
            type="button"
            onClick={toggleMute}
            disabled={!canMute}
            aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
            aria-pressed={isMuted}
            className={`w-14 h-14 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-400 ${
              isMuted
                ? "bg-amber-500/20 border-amber-500/40 text-amber-300 hover:bg-amber-500/30"
                : "bg-zinc-800 border-zinc-700 text-zinc-200 hover:bg-zinc-700"
            }`}
          >
            {isMuted ? (
              <MicOff className="w-6 h-6" aria-hidden="true" />
            ) : (
              <Mic className="w-6 h-6" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={hangUp}
            aria-label="End call"
            className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-600/25 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-400"
          >
            <PhoneOff className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default CallScreen;
