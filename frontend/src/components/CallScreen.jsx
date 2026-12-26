import { useCallback, useEffect } from "react";
import {
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";

function formatCallDuration(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

const CallScreen = () => {
  const status = useCallStore((s) => s.status);
  const mode = useCallStore((s) => s.mode);
  const peer = useCallStore((s) => s.peer);
  const isMuted = useCallStore((s) => s.isMuted);
  const isCameraOn = useCallStore((s) => s.isCameraOn);
  const remoteCameraOn = useCallStore((s) => s.remoteCameraOn);
  const hasMultipleCameras = useCallStore((s) => s.hasMultipleCameras);
  const facingMode = useCallStore((s) => s.facingMode);
  const durationSeconds = useCallStore((s) => s.durationSeconds);
  const audioPlaybackBlocked = useCallStore((s) => s.audioPlaybackBlocked);
  const toggleMute = useCallStore((s) => s.toggleMute);
  const toggleCamera = useCallStore((s) => s.toggleCamera);
  const flipCamera = useCallStore((s) => s.flipCamera);
  const hangUp = useCallStore((s) => s.hangUp);
  const enableRemoteAudio = useCallStore((s) => s.enableRemoteAudio);
  const registerLocalVideoElement = useCallStore((s) => s.registerLocalVideoElement);

  const localVideoRef = useCallback(
    (el) => {
      registerLocalVideoElement(el);
    },
    [registerLocalVideoElement]
  );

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

  const canControlMedia =
    status === CALL_STATES.CONNECTING || status === CALL_STATES.ACTIVE;

  if (mode === "video") {
    const showRemoteVideoBackdrop =
      remoteCameraOn &&
      (status === CALL_STATES.CONNECTING || status === CALL_STATES.ACTIVE);

    return (
      <div
        className={`motion-overlay-enter fixed inset-0 z-50 flex flex-col justify-between ${
          showRemoteVideoBackdrop ? "bg-transparent" : "bg-zinc-950"
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="active-call-title"
      >
        {/* Remote camera-off / ringing fallback avatar */}
        {!showRemoteVideoBackdrop && (
          <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="relative w-28 h-28 sm:w-32 sm:h-32 flex items-center justify-center">
              {(status === CALL_STATES.OUTGOING_RINGING ||
                status === CALL_STATES.CONNECTING) && (
                <span className="absolute inset-0 rounded-full bg-indigo-500/20 animate-ping" />
              )}
              {peer.profilePic ? (
                <img
                  src={peer.profilePic}
                  alt={peer.fullName}
                  className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover border-2 border-indigo-500/40"
                />
              ) : (
                <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-indigo-600/25 text-indigo-300 border-2 border-indigo-500/40 flex items-center justify-center text-4xl font-bold">
                  {peer.fullName?.charAt(0)?.toUpperCase() || "U"}
                </div>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              {status === CALL_STATES.ACTIVE && !remoteCameraOn
                ? `${peer.fullName}'s camera is off`
                : statusText}
            </p>
          </div>
        )}

        {/* Top header bar */}
        <div className="relative z-10 flex items-start justify-between gap-3 p-4 sm:p-6 bg-gradient-to-b from-black/70 via-black/30 to-transparent">
          <div className="min-w-0">
            <h2
              id="active-call-title"
              className="text-lg sm:text-xl font-semibold text-white truncate drop-shadow"
            >
              {peer.fullName}
            </h2>
            <p
              className={`text-xs sm:text-sm font-mono drop-shadow ${
                status === CALL_STATES.ACTIVE ? "text-emerald-300" : "text-zinc-300"
              }`}
              aria-live="polite"
            >
              {statusText}
            </p>
          </div>

          {audioPlaybackBlocked && canControlMedia && (
            <button
              type="button"
              onClick={enableRemoteAudio}
              aria-label="Tap to enable audio"
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-100 hover:bg-amber-500/30 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400 shrink-0"
            >
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              Tap to enable audio
            </button>
          )}
        </div>

        {/* Corner local preview (mirrored) */}
        <div className="fixed bottom-24 right-4 sm:bottom-28 sm:right-6 z-20 w-24 h-36 sm:w-40 sm:h-28 md:w-48 md:h-32 rounded-xl overflow-hidden border border-zinc-700/80 bg-zinc-900 shadow-2xl">
          <video
            ref={localVideoRef}
            muted
            autoPlay
            playsInline
            aria-label="Your camera preview"
            className={`w-full h-full object-cover ${
              facingMode === "user" ? "-scale-x-100" : ""
            } ${isCameraOn ? "opacity-100" : "opacity-0"}`}
          />
          {!isCameraOn && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-zinc-900 text-zinc-400">
              <VideoOff className="w-5 h-5" aria-hidden="true" />
              <span className="text-[10px]">Camera off</span>
            </div>
          )}
        </div>

        {/* Bottom controls bar */}
        <div className="relative z-10 p-5 sm:p-6 pb-8 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
          <div className="mx-auto flex items-center justify-center gap-3 sm:gap-5">
            <button
              type="button"
              onClick={toggleMute}
              disabled={!canControlMedia}
              aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
              aria-pressed={isMuted}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-400 ${
                isMuted
                  ? "bg-amber-500/25 border-amber-500/50 text-amber-200 hover:bg-amber-500/35"
                  : "bg-zinc-900/80 border-zinc-600/70 text-white hover:bg-zinc-800"
              }`}
            >
              {isMuted ? (
                <MicOff className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
              ) : (
                <Mic className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              disabled={!canControlMedia}
              aria-label={isCameraOn ? "Turn camera off" : "Turn camera on"}
              aria-pressed={!isCameraOn}
              className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-400 ${
                !isCameraOn
                  ? "bg-amber-500/25 border-amber-500/50 text-amber-200 hover:bg-amber-500/35"
                  : "bg-zinc-900/80 border-zinc-600/70 text-white hover:bg-zinc-800"
              }`}
            >
              {isCameraOn ? (
                <Video className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
              ) : (
                <VideoOff className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
              )}
            </button>

            {hasMultipleCameras && (
              <button
                type="button"
                onClick={flipCamera}
                disabled={!canControlMedia}
                aria-label="Flip camera"
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border bg-zinc-900/80 border-zinc-600/70 text-white hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-indigo-400"
              >
                <RefreshCw className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={hangUp}
              aria-label="End call"
              className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shadow-lg shadow-rose-600/30 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-rose-400"
            >
              <PhoneOff className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="motion-overlay-enter fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/90 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="active-call-title"
    >
      <div className="motion-panel-enter w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900/95 p-8 shadow-2xl text-center space-y-6">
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

        {audioPlaybackBlocked && canControlMedia && (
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
            disabled={!canControlMedia}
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
