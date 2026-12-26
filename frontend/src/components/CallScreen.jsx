import { useCallback, useEffect, useRef, useState } from "react";
import { animate } from "animejs";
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
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { formatCallTimer, formatLiveCallPill } from "../lib/chatBubbles.js";

const EXIT_DURATION_MS = 180;

const LiveCallPill = ({ durationSeconds, peerName }) => (
  <div
    data-live-call-pill
    className="eclipse-pill-border inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-mono text-xs font-medium tracking-wider text-text shadow-lg max-w-full"
    aria-live="polite"
  >
    <span
      className="h-2 w-2 rounded-full bg-crimson shrink-0 animate-pulse motion-reduce:animate-none"
      aria-hidden="true"
    />
    <span className="truncate">
      {formatLiveCallPill(durationSeconds, peerName)}
    </span>
  </div>
);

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
  const registerLocalVideoElement = useCallStore(
    (s) => s.registerLocalVideoElement
  );
  const reducedMotion = usePrefersReducedMotion();

  const localVideoRef = useCallback(
    (el) => {
      registerLocalVideoElement(el);
    },
    [registerLocalVideoElement]
  );

  const isVisible =
    (status === CALL_STATES.OUTGOING_RINGING ||
      status === CALL_STATES.CONNECTING ||
      status === CALL_STATES.ACTIVE) &&
    Boolean(peer);

  const [snapshot, setSnapshot] = useState(() =>
    isVisible ? { peer, mode, lastStatus: status } : null
  );

  // Adjust snapshot state during render (no synchronous setState inside effects)
  if (isVisible) {
    if (
      !snapshot ||
      snapshot.peer !== peer ||
      snapshot.mode !== mode ||
      snapshot.lastStatus !== status
    ) {
      setSnapshot({ peer, mode, lastStatus: status });
    }
  } else if (reducedMotion && snapshot !== null) {
    setSnapshot(null);
  }

  const isExiting = !isVisible && Boolean(snapshot) && !reducedMotion;
  const overlayRef = useRef(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!isExiting) return;

    const targets = [overlayRef.current, panelRef.current].filter(Boolean);
    let cancelled = false;
    const anim =
      targets.length > 0
        ? animate(targets, {
            opacity: 0,
            translateY: 8,
            duration: EXIT_DURATION_MS,
            ease: "inQuad",
            onComplete: () => {
              if (!cancelled) setSnapshot(null);
            },
          })
        : null;

    const timer = setTimeout(() => {
      if (!cancelled) setSnapshot(null);
    }, EXIT_DURATION_MS + 40);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      anim?.cancel?.();
    };
  }, [isExiting]);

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

  if (!snapshot) return null;

  const activePeer = isVisible ? peer : snapshot.peer;
  const activeMode = isVisible ? mode : snapshot.mode;
  const activeStatus = isVisible
    ? status
    : status === CALL_STATES.ENDED
    ? CALL_STATES.ENDED
    : snapshot.lastStatus;

  const isCallActive = activeStatus === CALL_STATES.ACTIVE;
  const statusText =
    activeStatus === CALL_STATES.OUTGOING_RINGING
      ? "Calling..."
      : activeStatus === CALL_STATES.CONNECTING
      ? "Connecting..."
      : activeStatus === CALL_STATES.ENDED
      ? "Call ended"
      : formatCallTimer(durationSeconds);

  const canControlMedia =
    !isExiting &&
    (activeStatus === CALL_STATES.CONNECTING || isCallActive);

  if (activeMode === "video") {
    const showRemoteVideoBackdrop =
      remoteCameraOn &&
      (activeStatus === CALL_STATES.CONNECTING || isCallActive);

    return (
      <div
        ref={overlayRef}
        data-call-screen-state={isExiting ? "exiting" : "open"}
        className={`motion-overlay-enter fixed inset-0 z-50 h-dvh flex flex-col justify-between ${
          showRemoteVideoBackdrop ? "bg-transparent" : "bg-void"
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="active-call-title"
      >
        {/* Remote camera-off / ringing fallback avatar */}
        {!showRemoteVideoBackdrop && (
          <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="relative w-28 h-28 sm:w-32 sm:h-32 flex items-center justify-center">
              {(activeStatus === CALL_STATES.OUTGOING_RINGING ||
                activeStatus === CALL_STATES.CONNECTING) && (
                <span className="absolute inset-0 rounded-full bg-crimson/25 animate-ping motion-reduce:animate-none" />
              )}
              <div className={isCallActive ? "orbit-ring-online" : "orbit-ring-offline"}>
                {activePeer.profilePic ? (
                  <img
                    src={activePeer.profilePic}
                    alt={activePeer.fullName}
                    className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover bg-surface block"
                  />
                ) : (
                  <div className="relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-surface text-violet-300 flex items-center justify-center text-4xl font-display font-bold">
                    {activePeer.fullName?.charAt(0)?.toUpperCase() || "U"}
                  </div>
                )}
              </div>
            </div>
            <p className="text-xs font-mono text-muted">
              {isCallActive && !remoteCameraOn
                ? `${activePeer.fullName}'s camera is off`
                : statusText}
            </p>
          </div>
        )}

        {/* Top header bar */}
        <div className="relative z-10 flex items-start justify-between gap-3 p-4 sm:p-6 bg-gradient-to-b from-void/85 via-void/40 to-transparent">
          <div className="min-w-0 space-y-1.5">
            {isCallActive ? (
              <>
                <h2 id="active-call-title" className="sr-only">
                  {activePeer.fullName}
                </h2>
                <LiveCallPill
                  durationSeconds={durationSeconds}
                  peerName={activePeer.fullName}
                />
              </>
            ) : (
              <>
                <h2
                  id="active-call-title"
                  className="font-display text-lg sm:text-xl font-semibold text-text truncate drop-shadow"
                >
                  {activePeer.fullName}
                </h2>
                <p
                  className="text-xs sm:text-sm font-mono text-muted drop-shadow"
                  aria-live="polite"
                >
                  {statusText}
                </p>
              </>
            )}
          </div>

          {audioPlaybackBlocked && canControlMedia && (
            <button
              type="button"
              onClick={enableRemoteAudio}
              aria-label="Tap to enable audio"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-corona/45 bg-corona/20 px-4 py-1.5 text-xs font-mono font-medium text-corona hover:bg-corona/30 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-corona shrink-0"
            >
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              Tap to enable audio
            </button>
          )}
        </div>

        {/* Corner local preview (mirrored) — kept mounted during exit fade */}
        <div className="fixed bottom-28 right-4 sm:bottom-32 sm:right-6 z-20 w-24 h-36 sm:w-40 sm:h-28 md:w-48 md:h-32 rounded-[22px] overflow-hidden border border-rim bg-surface shadow-2xl">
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
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-surface text-muted">
              <VideoOff className="w-5 h-5" aria-hidden="true" />
              <span className="font-mono text-[10px]">Camera off</span>
            </div>
          )}
        </div>

        {/* Bottom controls dock */}
        <div className="relative z-10 p-4 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] bg-gradient-to-t from-void/90 via-void/45 to-transparent">
          <div className="mx-auto w-fit glass rounded-full px-3 py-2 flex items-center justify-center gap-3 sm:gap-4 shadow-2xl">
            <button
              type="button"
              onClick={toggleMute}
              disabled={!canControlMedia}
              aria-label={isMuted ? "Unmute microphone" : "Mute microphone"}
              aria-pressed={isMuted}
              className={`min-w-[48px] min-h-[48px] sm:w-14 sm:h-14 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                isMuted
                  ? "bg-corona/25 border-corona/55 text-corona hover:bg-corona/35"
                  : "bg-surface/85 border-rim text-text hover:bg-surface"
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
              className={`min-w-[48px] min-h-[48px] sm:w-14 sm:h-14 rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                !isCameraOn
                  ? "bg-corona/25 border-corona/55 text-corona hover:bg-corona/35"
                  : "bg-surface/85 border-rim text-text hover:bg-surface"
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
                className="min-w-[48px] min-h-[48px] sm:w-14 sm:h-14 rounded-full border bg-surface/85 border-rim text-text hover:bg-surface flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
              >
                <RefreshCw className="w-5 h-5 sm:w-6 sm:h-6" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={hangUp}
              disabled={isExiting}
              aria-label="End call"
              className="min-w-[48px] min-h-[48px] sm:w-14 sm:h-14 rounded-full bg-danger hover:bg-danger/90 text-void flex items-center justify-center shadow-lg transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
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
      ref={overlayRef}
      data-call-screen-state={isExiting ? "exiting" : "open"}
      className="motion-overlay-enter fixed inset-0 z-50 h-dvh flex items-center justify-center bg-void/90 backdrop-blur-md p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="active-call-title"
    >
      <div
        ref={panelRef}
        className="motion-panel-enter w-full max-w-sm rounded-[28px] glass p-8 shadow-2xl text-center space-y-6"
      >
        {isCallActive && (
          <div className="flex justify-center">
            <LiveCallPill
              durationSeconds={durationSeconds}
              peerName={activePeer.fullName}
            />
          </div>
        )}

        <div className="relative mx-auto w-28 h-28 flex items-center justify-center">
          {(activeStatus === CALL_STATES.OUTGOING_RINGING ||
            activeStatus === CALL_STATES.CONNECTING) && (
            <span className="absolute inset-0 rounded-full bg-crimson/25 animate-ping motion-reduce:animate-none" />
          )}
          <div className={isCallActive ? "orbit-ring-online" : "orbit-ring-offline"}>
            {activePeer.profilePic ? (
              <img
                src={activePeer.profilePic}
                alt={activePeer.fullName}
                className="relative w-24 h-24 rounded-full object-cover bg-surface block"
              />
            ) : (
              <div className="relative w-24 h-24 rounded-full bg-surface text-violet-300 flex items-center justify-center text-3xl font-display font-bold">
                {activePeer.fullName?.charAt(0)?.toUpperCase() || "U"}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <h2
            id="active-call-title"
            className="font-display text-xl font-semibold text-text truncate"
          >
            {activePeer.fullName}
          </h2>
          {!isCallActive && (
            <p className="text-sm font-mono text-muted" aria-live="polite">
              {statusText}
            </p>
          )}
        </div>

        {audioPlaybackBlocked && canControlMedia && (
          <button
            type="button"
            onClick={enableRemoteAudio}
            aria-label="Tap to enable audio"
            className="mx-auto inline-flex min-h-[44px] items-center gap-2 rounded-full border border-corona/45 bg-corona/15 px-4 py-1.5 text-xs font-mono font-medium text-corona hover:bg-corona/25 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-corona"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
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
            className={`w-14 h-14 min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
              isMuted
                ? "bg-corona/20 border-corona/45 text-corona hover:bg-corona/30"
                : "bg-surface border-rim text-text hover:bg-violet/15"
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
            disabled={isExiting}
            aria-label="End call"
            className="w-14 h-14 min-w-[44px] min-h-[44px] rounded-full bg-danger hover:bg-danger/90 text-void flex items-center justify-center shadow-lg transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
          >
            <PhoneOff className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default CallScreen;
