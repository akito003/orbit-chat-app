import { useId, useRef } from "react";
import { animate, createMotionPath } from "animejs";
import {
  fadeAndRise,
  staggerList,
} from "../lib/motion.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { useIsomorphicLayoutEffect } from "../lib/useIsomorphicLayoutEffect.js";
import { APP_NAME } from "../lib/brand.js";
import { CheckCheck } from "lucide-react";

const ORBIT_ELLIPSE_PATH =
  "M 30 70 a 150 42 0 1 0 300 0 a 150 42 0 1 0 -300 0";

const AuthImagePanel = ({
  title = APP_NAME,
  subtitle = "REAL-TIME · ENCRYPTED · ZERO NOISE",
  showSamples = true,
}) => {
  const containerRef = useRef(null);
  const orbitPathRef = useRef(null);
  const orbitDotRef = useRef(null);
  const dotsRef = useRef(null);
  const gradientId = useId();
  const reducedMotion = usePrefersReducedMotion();

  useIsomorphicLayoutEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const cleanups = [];
    const reduced = reducedMotion;

    // 1. Staggered entrance for left-side blocks
    const revealNodes = root.querySelectorAll("[data-auth-reveal]");
    if (revealNodes.length > 0) {
      cleanups.push(
        fadeAndRise(revealNodes, {
          distance: 18,
          duration: 520,
          delay: 40,
          reducedMotion: reduced,
        })
      );
    }

    const bubbleNodes = root.querySelectorAll("[data-auth-bubble]");
    if (bubbleNodes.length > 0) {
      cleanups.push(
        staggerList(bubbleNodes, {
          distance: 14,
          duration: 460,
          step: 90,
          start: 160,
          reducedMotion: reduced,
        })
      );
    }

    // 2. Orbiting dot along the inline SVG ellipse path
    const orbitPathEl = orbitPathRef.current;
    const orbitDotEl = orbitDotRef.current;
    if (orbitPathEl && orbitDotEl) {
      if (reduced) {
        orbitDotEl.setAttribute("transform", "translate(330 70)");
      } else {
        const motionPath = createMotionPath(orbitPathEl);
        const orbitAnim = animate(orbitDotEl, {
          translateX: motionPath.translateX,
          translateY: motionPath.translateY,
          duration: 5200,
          ease: "linear",
          loop: true,
        });
        cleanups.push(orbitAnim);
      }
    }

    // 3. Bouncing typing dots loop
    const dotNodes = dotsRef.current?.querySelectorAll("[data-typing-dot]");
    if (dotNodes && dotNodes.length > 0 && !reduced) {
      const dotsAnim = animate(dotNodes, {
        translateY: [0, -4, 0],
        opacity: [0.4, 1, 0.4],
        duration: 950,
        ease: "inOutSine",
        loop: true,
        delay: (_el, index) => index * 140,
      });
      cleanups.push(dotsAnim);
    }

    return () => {
      for (const handle of cleanups) {
        try {
          handle?.cancel?.();
        } catch {
          // Ignore animation cleanup errors on unmount
        }
      }
    };
  }, [reducedMotion]);

  return (
    <section
      ref={containerRef}
      aria-label={`${APP_NAME} overview`}
      className="flex flex-col justify-center gap-6 lg:gap-8 w-full min-w-0"
    >
      {/* Wordmark & Mono Microcopy */}
      <div className="space-y-3" data-auth-reveal>
        <div className="inline-flex items-center gap-2 rounded-full border border-rim bg-surface/80 px-3 py-1">
          <span className="h-2 w-2 rounded-full bg-crimson" aria-hidden="true" />
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
            Live Channel
          </span>
        </div>

        <h1 className="font-display lowercase text-5xl sm:text-6xl lg:text-7xl font-bold tracking-[-0.04em] leading-[0.95] text-text">
          {title}
          <span className="text-corona" aria-hidden="true">
            .
          </span>
        </h1>

        <p className="font-mono text-xs sm:text-sm tracking-[0.06em] text-muted max-w-md">
          {subtitle}
        </p>
      </div>

      {/* Inline SVG Ellipse Orbit Motif */}
      <div
        className="w-full max-w-md rounded-2xl border border-rim bg-surface/50 px-4 py-3 overflow-hidden"
        data-auth-reveal
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 360 140"
          className="w-full h-24 sm:h-28 overflow-visible"
          fill="none"
          data-orbit-motif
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
              strokeWidth="2.25"
              strokeLinecap="round"
            />
            <circle
              cx="180"
              cy="70"
              r="7"
              fill="var(--color-violet-button)"
              opacity="0.35"
            />
            <circle cx="180" cy="70" r="3.5" fill="var(--color-text)" />
            <g ref={orbitDotRef} transform="translate(330 70)" data-orbit-dot>
              <circle r="8" fill="var(--color-corona)" opacity="0.22" />
              <circle r="4.5" fill="var(--color-corona)" />
            </g>
          </g>
        </svg>
      </div>

      {/* Three static stacked sample chat bubbles + typing dots (desktop & tablet) */}
      {showSamples && (
        <div
          className="hidden sm:flex flex-col gap-1.5 w-full max-w-sm"
          aria-hidden="true"
        >
          {/* Bubble 1 (incoming, top of stack -> tight bottom-left corner) */}
          <div
            data-auth-bubble
            className="glass self-start max-w-[85%] px-4 py-2.5 text-sm text-text rounded-t-[22px] rounded-br-[22px] rounded-bl-[6px]"
          >
            Just landed. Ready for the voice check?
          </div>

          {/* Bubble 2 (incoming, bottom of stack -> tight top-left corner) */}
          <div
            data-auth-bubble
            className="glass self-start max-w-[85%] px-4 py-2.5 text-sm text-text rounded-tr-[22px] rounded-b-[22px] rounded-tl-[6px]"
          >
            Audio is crystal clear on this build.
          </div>

          {/* Bubble 3 (outgoing deep violet tint bubble) */}
          <div
            data-auth-bubble
            className="self-end mt-1 max-w-[85%] bg-outgoing border border-violet/45 text-text px-4 py-2.5 text-sm font-medium rounded-t-[22px] rounded-bl-[22px] rounded-br-[6px] flex items-end gap-2"
          >
            <span>Jumping in now.</span>
            <CheckCheck className="w-3.5 h-3.5 shrink-0 mb-0.5 text-violet" />
          </div>

          {/* Typing indicator */}
          <div
            ref={dotsRef}
            data-auth-bubble
            className="glass self-start mt-1 inline-flex items-center gap-1.5 rounded-[22px] rounded-tl-[6px] px-3.5 py-2.5"
          >
            <span
              data-typing-dot
              className="h-1.5 w-1.5 rounded-full bg-violet"
            />
            <span
              data-typing-dot
              className="h-1.5 w-1.5 rounded-full bg-violet"
            />
            <span
              data-typing-dot
              className="h-1.5 w-1.5 rounded-full bg-violet"
            />
            <span className="ml-1 font-mono text-[10px] uppercase tracking-wider text-muted">
              typing
            </span>
          </div>
        </div>
      )}
    </section>
  );
};

export default AuthImagePanel;
