import { useEffect, useRef, useState } from "react";
import { animate } from "animejs";
import { Phone, PhoneOff, Video, VideoOff } from "lucide-react";
import { CALL_STATES, useCallStore } from "../store/useCallStore.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";

const EXIT_DURATION_MS = 180;

const IncomingCallModal = () => {
  const status = useCallStore((s) => s.status);
  const mode = useCallStore((s) => s.mode);
  const peer = useCallStore((s) => s.peer);
  const acceptCall = useCallStore((s) => s.acceptCall);
  const declineCall = useCallStore((s) => s.declineCall);
  const reducedMotion = usePrefersReducedMotion();

  const isOpen = status === CALL_STATES.INCOMING_RINGING && Boolean(peer);
  const [snapshot, setSnapshot] = useState(() =>
    isOpen ? { peer, mode } : null
  );

  // Adjust snapshot state during render (no synchronous setState inside effects)
  if (isOpen) {
    if (!snapshot || snapshot.peer !== peer || snapshot.mode !== mode) {
      setSnapshot({ peer, mode });
    }
  } else if (reducedMotion && snapshot !== null) {
    setSnapshot(null);
  }

  const isExiting = !isOpen && Boolean(snapshot) && !reducedMotion;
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
    if (!isOpen) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        declineCall();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, declineCall]);

  if (!snapshot) return null;

  const activePeer = isOpen ? peer : snapshot.peer;
  const activeMode = isOpen ? mode : snapshot.mode;
  const isVideo = activeMode === "video";

  return (
    <div
      ref={overlayRef}
      data-call-modal-state={isExiting ? "exiting" : "open"}
      className="motion-overlay-enter fixed inset-0 z-50 h-dvh flex items-center justify-center bg-void/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="incoming-call-title"
    >
      <div
        ref={panelRef}
        className="motion-panel-enter w-full max-w-sm rounded-[28px] glass p-7 shadow-2xl text-center space-y-5"
      >
        <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-crimson/25 animate-ping motion-reduce:animate-none" />
          <div className="orbit-ring-online">
            {activePeer.profilePic ? (
              <img
                src={activePeer.profilePic}
                alt={activePeer.fullName}
                className="relative w-20 h-20 rounded-full object-cover bg-surface block"
              />
            ) : (
              <div className="relative w-20 h-20 rounded-full bg-surface text-violet-300 flex items-center justify-center text-2xl font-display font-bold">
                {activePeer.fullName?.charAt(0)?.toUpperCase() || "U"}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-rim bg-surface/80 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-corona">
            <span className="h-1.5 w-1.5 rounded-full bg-crimson animate-pulse motion-reduce:animate-none" aria-hidden="true" />
            <span>{isVideo ? "Incoming video call" : "Incoming voice call..."}</span>
          </div>
          <h2
            id="incoming-call-title"
            className="font-display text-xl font-semibold text-text truncate"
          >
            {activePeer.fullName}
          </h2>
        </div>

        <div className="flex items-center justify-center gap-6 pt-2">
          <button
            type="button"
            disabled={isExiting}
            onClick={declineCall}
            aria-label={isVideo ? "Decline video call" : "Decline voice call"}
            className="w-14 h-14 min-w-[44px] min-h-[44px] rounded-full bg-danger hover:bg-danger/90 text-void flex items-center justify-center shadow-lg transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
          >
            <PhoneOff className="w-6 h-6" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={isExiting}
            onClick={() => acceptCall({ withCamera: true })}
            aria-label={isVideo ? "Accept video call" : "Accept voice call"}
            autoFocus
            className="w-14 h-14 min-w-[44px] min-h-[44px] rounded-full bg-success hover:bg-success/90 text-void flex items-center justify-center shadow-lg transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"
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
            disabled={isExiting}
            onClick={() => acceptCall({ withCamera: false })}
            aria-label="Answer with camera off"
            className="mx-auto inline-flex min-h-[44px] items-center gap-1.5 px-4 py-1.5 rounded-full bg-surface hover:bg-violet/15 border border-rim text-xs font-medium text-text transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <VideoOff className="w-4 h-4" aria-hidden="true" />
            Answer with camera off
          </button>
        )}
      </div>
    </div>
  );
};

export default IncomingCallModal;
