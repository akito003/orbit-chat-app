import { useRef } from "react";
import { animate } from "animejs";
import { usePrefersReducedMotion } from "../../lib/useMediaQuery.js";
import { useIsomorphicLayoutEffect } from "../../lib/useIsomorphicLayoutEffect.js";
import { evaluatePasswordStrength } from "./passwordStrength.js";

const LEVEL_META = {
  0: { colorClass: "bg-surface", textClass: "text-muted" },
  1: { colorClass: "bg-danger", textClass: "text-danger" },
  2: { colorClass: "bg-corona", textClass: "text-corona" },
  3: { colorClass: "bg-violet", textClass: "text-violet-300" },
  4: { colorClass: "bg-success", textClass: "text-success" },
};

const PasswordStrengthMeter = ({ password = "" }) => {
  const { score, label } = evaluatePasswordStrength(password);
  const meta = LEVEL_META[score] || LEVEL_META[0];
  const barRef = useRef(null);
  const prevScoreRef = useRef(score);
  const reducedMotion = usePrefersReducedMotion();

  useIsomorphicLayoutEffect(() => {
    const container = barRef.current;
    if (!container) return;
    if (reducedMotion) {
      prevScoreRef.current = score;
      return;
    }

    const segments = container.querySelectorAll("[data-strength-segment]");
    if (!segments.length) return;

    const changedUp = score > prevScoreRef.current;
    prevScoreRef.current = score;

    if (!changedUp || score === 0) return;

    const anim = animate(segments[score - 1], {
      scaleY: [0.65, 1.25, 1],
      opacity: [0.6, 1],
      duration: 280,
      ease: "outBack",
    });

    return () => {
      anim?.cancel?.();
    };
  }, [score, reducedMotion]);

  return (
    <div className="space-y-1.5 pt-0.5" data-strength-score={score}>
      <div
        ref={barRef}
        className="grid grid-cols-4 gap-1.5"
        aria-hidden="true"
      >
        {[1, 2, 3, 4].map((index) => (
          <span
            key={index}
            data-strength-segment={index}
            className={`h-1.5 rounded-full transition-colors duration-200 ${
              index <= score ? meta.colorClass : "bg-surface"
            }`}
          />
        ))}
      </div>
      <div className="flex items-center justify-between text-[11px] font-mono">
        <span className="text-muted uppercase tracking-wider">Strength</span>
        <span
          aria-live="polite"
          className={`uppercase tracking-wider font-medium ${meta.textClass}`}
        >
          {label ? label : "—"}
          {label && (
            <span className="sr-only"> password strength</span>
          )}
        </span>
      </div>
    </div>
  );
};

export default PasswordStrengthMeter;
