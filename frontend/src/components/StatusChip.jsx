import { useEffect, useState } from "react";
import { formatStatusRemaining, isStatusActive } from "../lib/status.js";

const TICK_INTERVAL_MS = 30_000;

const StatusChip = ({ status, compact = false, className = "" }) => {
  const [now, setNow] = useState(() => Date.now());
  const expiresMs = status?.expiresAt ? new Date(status.expiresAt).getTime() : NaN;

  useEffect(() => {
    if (!Number.isFinite(expiresMs)) return;

    const current = Date.now();
    const remainingMs = expiresMs - current;
    if (remainingMs <= 0) return;

    // Schedule exact expiry tick so the chip disappears immediately when time runs out
    const expiryDelay = Math.min(remainingMs + 25, 2_147_483_647);
    const expiryTimer = setTimeout(() => {
      setNow(Date.now());
    }, expiryDelay);

    const intervalTimer = setInterval(() => {
      setNow(Date.now());
    }, TICK_INTERVAL_MS);

    return () => {
      clearTimeout(expiryTimer);
      clearInterval(intervalTimer);
    };
  }, [expiresMs]);

  if (!isStatusActive(status, now)) return null;

  const remainingLabel = formatStatusRemaining(status.expiresAt, now);
  if (!remainingLabel) return null;

  const emoji = typeof status.emoji === "string" ? status.emoji.trim() : "";
  const text = typeof status.text === "string" ? status.text.trim() : "";

  return (
    <span
      data-status-chip
      title={`${emoji ? `${emoji} ` : ""}${text ? `${text} · ` : ""}${remainingLabel}`}
      className={`inline-flex items-center gap-1.5 rounded-full border border-rim bg-surface/90 font-mono text-muted max-w-full min-w-0 ${
        compact ? "px-2 py-0.5 text-[10px] leading-tight" : "px-2.5 py-1 text-[11px] leading-tight"
      } ${className}`.trim()}
    >
      {emoji && (
        <span aria-hidden="true" className="shrink-0 leading-none">
          {emoji}
        </span>
      )}
      {text && <span className="truncate text-text/90">{text}</span>}
      <span className="shrink-0 text-muted">· {remainingLabel}</span>
    </span>
  );
};

export default StatusChip;
