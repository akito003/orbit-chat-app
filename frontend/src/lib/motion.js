import { animate, createDrawable, stagger } from "animejs";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function createNoopHandle() {
  return {
    animation: null,
    cancel() {},
    revert() {},
  };
}

function wrapHandle(animation) {
  let cancelled = false;
  return {
    animation,
    cancel() {
      if (cancelled) return;
      cancelled = true;
      try {
        animation?.cancel?.();
      } catch {
        // Ignore cleanup errors on detached nodes
      }
    },
    revert() {
      if (cancelled) return;
      cancelled = true;
      try {
        if (typeof animation?.revert === "function") {
          animation.revert();
        } else {
          animation?.cancel?.();
        }
      } catch {
        // Ignore cleanup errors on detached nodes
      }
    },
  };
}

function resolveElements(targets) {
  if (!targets) return [];
  if (typeof targets === "string") {
    if (typeof document === "undefined") return [];
    return Array.from(document.querySelectorAll(targets));
  }
  if (Array.isArray(targets)) return targets.filter(Boolean);
  if (typeof NodeList !== "undefined" && targets instanceof NodeList) {
    return Array.from(targets);
  }
  return [targets];
}

function settleFinalState(targets, styles) {
  const elements = resolveElements(targets);
  for (const el of elements) {
    if (!el?.style) continue;
    for (const [prop, value] of Object.entries(styles)) {
      el.style[prop] = value;
    }
  }
}

/**
 * Returns true when the user prefers reduced motion.
 */
export function prefersReducedMotion(
  matchMediaFn = typeof window !== "undefined" ? window.matchMedia : null
) {
  if (typeof matchMediaFn !== "function") return false;
  try {
    return Boolean(matchMediaFn(REDUCED_MOTION_QUERY)?.matches);
  } catch {
    return false;
  }
}

/**
 * Safely cancels any handle returned by the helpers in this module.
 */
export function cancelAnimation(handle) {
  if (!handle) return;
  try {
    if (typeof handle.cancel === "function") {
      handle.cancel();
    } else if (typeof handle.pause === "function") {
      handle.pause();
    }
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Fade-and-rise entrance animation using compositor-friendly opacity + translateY.
 * Supports both `delay` and `start` (matching staggerList ergonomics).
 * Pre-applies the initial hidden frame synchronously to avoid a flash before animating.
 * Jumps directly to the final visible state when reduced motion is preferred.
 */
export function fadeAndRise(
  targets,
  {
    distance = 16,
    duration = 420,
    delay = 0,
    start = 0,
    ease = "outQuart",
    reducedMotion,
    _animate = animate,
  } = {}
) {
  const shouldReduce =
    typeof reducedMotion === "boolean" ? reducedMotion : prefersReducedMotion();

  if (!targets) return createNoopHandle();

  if (shouldReduce) {
    settleFinalState(targets, { opacity: "1", transform: "translateY(0px)" });
    return createNoopHandle();
  }

  settleFinalState(targets, {
    opacity: "0",
    transform: `translateY(${distance}px)`,
  });

  const effectiveDelay = delay + start;

  const animation = _animate(targets, {
    opacity: [0, 1],
    translateY: [distance, 0],
    duration,
    delay: effectiveDelay,
    ease,
  });

  return wrapHandle(animation);
}

/**
 * Staggered fade-and-rise animation for sibling lists.
 * Pre-applies the initial hidden frame synchronously to avoid a flash before animating.
 * Jumps directly to the final visible state when reduced motion is preferred.
 */
export function staggerList(
  targets,
  {
    distance = 12,
    duration = 380,
    step = 48,
    start = 0,
    ease = "outQuart",
    reducedMotion,
    _animate = animate,
    _stagger = stagger,
  } = {}
) {
  const shouldReduce =
    typeof reducedMotion === "boolean" ? reducedMotion : prefersReducedMotion();

  if (!targets) return createNoopHandle();

  if (shouldReduce) {
    settleFinalState(targets, { opacity: "1", transform: "translateY(0px)" });
    return createNoopHandle();
  }

  settleFinalState(targets, {
    opacity: "0",
    transform: `translateY(${distance}px)`,
  });

  const animation = _animate(targets, {
    opacity: [0, 1],
    translateY: [distance, 0],
    duration,
    delay: _stagger(step, { start }),
    ease,
  });

  return wrapHandle(animation);
}

/**
 * SVG line-draw animation via animejs v5 createDrawable().
 * Jumps directly to the fully drawn state when reduced motion is preferred.
 */
export function drawSvgLine(
  targets,
  {
    from = "0 0",
    to = "0 1",
    duration = 700,
    delay = 0,
    ease = "inOutQuad",
    reducedMotion,
    _animate = animate,
    _createDrawable = createDrawable,
  } = {}
) {
  const shouldReduce =
    typeof reducedMotion === "boolean" ? reducedMotion : prefersReducedMotion();

  if (!targets) return createNoopHandle();

  if (shouldReduce) {
    settleFinalState(targets, { strokeDashoffset: "0", opacity: "1" });
    return createNoopHandle();
  }

  const drawables = _createDrawable(targets);
  const animation = _animate(drawables, {
    draw: [from, to],
    duration,
    delay,
    ease,
  });

  return wrapHandle(animation);
}
