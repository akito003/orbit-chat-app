import { useEffect, useRef } from "react";
import { animate, createDrawable } from "animejs";
import {
  fadeAndRise,
  prefersReducedMotion,
  staggerList,
} from "../lib/motion.js";
import { APP_NAME } from "../lib/brand.js";
import { CheckCheck } from "lucide-react";

const PULSE_PATH =
  "M0 44 H110 L132 44 L148 14 L168 74 L188 22 L206 54 L222 44 H320 L342 44 L356 26 L372 62 L386 44 H520";

const AuthImagePanel = ({
  title = APP_NAME,
  subtitle = "REAL-TIME · ENCRYPTED · ZERO NOISE",
  showSamples = true,
}) => {
  const containerRef = useRef(null);
  const pulsePathRef = useRef(null);
  const dotsRef = useRef(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const cleanups = [];
    const reduced = prefersReducedMotion();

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

    // 2. Heartbeat / pulse line stroke-draw loop
    const pathEl = pulsePathRef.current;
    if (pathEl) {
      if (reduced) {
        pathEl.style.strokeDashoffset = "0";
        pathEl.style.opacity = "1";
      } else {
        const drawable = createDrawable(pathEl);
        const loopAnim = animate(drawable, {
          draw: ["0 0", "0 1", "1 1"],
          duration: 2600,
          ease: "inOutSine",
          loop: true,
        });
        cleanups.push(loopAnim);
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
  }, []);

  return (
    <section
      ref={containerRef}
      aria-label={`${APP_NAME} overview`}
      className="flex flex-col justify-center gap-6 lg:gap-8 w-full min-w-0"
    >
      {/* Wordmark & Mono Microcopy */}
      <div className="space-y-3" data-auth-reveal>
        <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/80 px-3 py-1">
          <span className="h-2 w-2 rounded-full bg-acid" aria-hidden="true" />
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
            Live Channel
          </span>
        </div>

        <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-bold tracking-[-0.04em] leading-[0.95] text-text">
          {title}
        </h1>

        <p className="font-mono text-xs sm:text-sm tracking-[0.06em] text-muted max-w-md">
          {subtitle}
        </p>
      </div>

      {/* Animated Heartbeat / Pulse Line */}
      <div
        className="w-full max-w-lg rounded-2xl border border-line bg-surface/40 px-4 py-3 overflow-hidden"
        data-auth-reveal
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 520 88"
          className="w-full h-14 sm:h-16 overflow-visible"
          fill="none"
          preserveAspectRatio="none"
        >
          <path
            d={PULSE_PATH}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            ref={pulsePathRef}
            d={PULSE_PATH}
            stroke="#D4FF00"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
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
            className="self-start max-w-[85%] bg-surface-2 border border-line px-4 py-2.5 text-sm text-text rounded-t-[22px] rounded-br-[22px] rounded-bl-[6px]"
          >
            Just landed. Ready for the voice check?
          </div>

          {/* Bubble 2 (incoming, bottom of stack -> tight top-left corner) */}
          <div
            data-auth-bubble
            className="self-start max-w-[85%] bg-surface-2 border border-line px-4 py-2.5 text-sm text-text rounded-tr-[22px] rounded-b-[22px] rounded-tl-[6px]"
          >
            Audio is crystal clear on this build.
          </div>

          {/* Bubble 3 (outgoing accent bubble) */}
          <div
            data-auth-bubble
            className="self-end mt-1 max-w-[85%] bg-acid text-obsidian px-4 py-2.5 text-sm font-medium rounded-t-[22px] rounded-bl-[22px] rounded-br-[6px] shadow-hard flex items-end gap-2"
          >
            <span>Jumping in now.</span>
            <CheckCheck className="w-3.5 h-3.5 shrink-0 mb-0.5 text-obsidian/70" />
          </div>

          {/* Typing indicator */}
          <div
            ref={dotsRef}
            data-auth-bubble
            className="self-start mt-1 inline-flex items-center gap-1.5 rounded-[22px] rounded-tl-[6px] border border-line bg-surface px-3.5 py-2.5"
          >
            <span
              data-typing-dot
              className="h-1.5 w-1.5 rounded-full bg-cyan"
            />
            <span
              data-typing-dot
              className="h-1.5 w-1.5 rounded-full bg-cyan"
            />
            <span
              data-typing-dot
              className="h-1.5 w-1.5 rounded-full bg-cyan"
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
