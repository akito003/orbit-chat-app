import { useId, useRef } from "react";
import { animate, createMotionPath } from "animejs";
import { APP_NAME } from "../lib/brand.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { useIsomorphicLayoutEffect } from "../lib/useIsomorphicLayoutEffect.js";

const ORBIT_ELLIPSE_PATH =
  "M 30 70 a 150 42 0 1 0 300 0 a 150 42 0 1 0 -300 0";

const NoChatSelected = () => {
  const orbitPathRef = useRef(null);
  const orbitDotRef = useRef(null);
  const gradientId = useId();
  const reducedMotion = usePrefersReducedMotion();

  useIsomorphicLayoutEffect(() => {
    const pathEl = orbitPathRef.current;
    const dotEl = orbitDotRef.current;
    if (!pathEl || !dotEl) return;

    if (reducedMotion) {
      dotEl.setAttribute("transform", "translate(330 70)");
      return;
    }

    const motionPath = createMotionPath(pathEl);
    const anim = animate(dotEl, {
      translateX: motionPath.translateX,
      translateY: motionPath.translateY,
      duration: 6400,
      ease: "linear",
      loop: true,
    });

    return () => {
      try {
        anim?.cancel?.();
      } catch {
        // Ignore cleanup errors on unmount
      }
    };
  }, [reducedMotion]);

  return (
    <div className="motion-page-enter w-full flex-1 flex flex-col items-center justify-center p-10 lg:p-16 bg-void/20">
      <div className="max-w-md w-full text-center space-y-6">
        {/* Calm inline SVG orbit motif */}
        <div
          className="mx-auto w-full max-w-[300px]"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 360 140"
            className="w-full h-24 overflow-visible"
            fill="none"
            data-empty-orbit-motif
          >
            <defs>
              <linearGradient
                id={gradientId}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <stop offset="0%" stopColor="var(--color-crimson)" />
                <stop offset="52%" stopColor="var(--color-violet-button)" />
                <stop offset="100%" stopColor="var(--color-corona)" />
              </linearGradient>
            </defs>

            <g transform="rotate(-10 180 70)">
              <path
                d={ORBIT_ELLIPSE_PATH}
                stroke="var(--color-rim)"
                strokeWidth="1.5"
              />
              <path
                ref={orbitPathRef}
                d={ORBIT_ELLIPSE_PATH}
                stroke={`url(#${gradientId})`}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <circle
                cx="180"
                cy="70"
                r="8"
                fill="var(--color-violet-button)"
                opacity="0.3"
              />
              <circle cx="180" cy="70" r="3.5" fill="var(--color-text)" />
              <g ref={orbitDotRef} transform="translate(330 70)">
                <circle r="7" fill="var(--color-corona)" opacity="0.22" />
                <circle r="4" fill="var(--color-corona)" />
              </g>
            </g>
          </svg>
        </div>

        {/* Calm wordmark & hint */}
        <div className="space-y-2">
          <h2 className="text-3xl font-display font-bold lowercase text-text tracking-[-0.03em]">
            {APP_NAME}
            <span className="text-corona" aria-hidden="true">.</span>
          </h2>
          <p className="text-muted text-sm leading-relaxed">
            Pick a conversation from your chats panel or find someone new in Discover.
          </p>
        </div>

        <div className="pt-1 flex items-center justify-center gap-6 text-xs text-muted font-mono">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
            Live presence
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-violet" aria-hidden="true" />
            End-to-end sync
          </span>
        </div>
      </div>
    </div>
  );
};

export default NoChatSelected;
