const STRENGTH_LABELS = {
  0: "",
  1: "weak",
  2: "ok",
  3: "good",
  4: "strong",
};

/**
 * Pure client-side visual heuristic for password strength.
 * Never blocks submit or alters validation rules.
 */
export function evaluatePasswordStrength(password = "") {
  if (!password) {
    return { score: 0, label: "" };
  }

  let points = 0;
  if (password.length >= 8) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password)) points += 1;
  if (/[^A-Za-z0-9]/.test(password)) points += 1;

  // Keep short passwords (< 8 chars) capped at "weak" visually
  const score =
    password.length < 8
      ? Math.max(1, Math.min(1, points))
      : Math.max(1, Math.min(4, points));
  return { score, label: STRENGTH_LABELS[score] };
}
