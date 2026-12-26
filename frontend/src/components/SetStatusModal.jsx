import { useState } from "react";
import { AlertCircle, Clock, Trash2, X } from "lucide-react";
import ModalDialog from "./ModalDialog.jsx";
import { Button } from "./ui/index.js";
import { useFriendStore } from "../store/useFriendStore.js";
import {
  STATUS_DURATIONS,
  STATUS_MAX_TEXT_LENGTH,
  STATUS_PRESETS,
  isStatusActive,
  parseStatusInput,
  validateStatusDraft,
} from "../lib/status.js";

const SetStatusForm = ({ currentStatus, onClose }) => {
  const setUserStatus = useFriendStore((s) => s.setUserStatus);
  const clearUserStatus = useFriendStore((s) => s.clearUserStatus);
  const isUpdatingStatus = useFriendStore((s) => s.isUpdatingStatus);

  const hasExisting = isStatusActive(currentStatus);
  const [rawInput, setRawInput] = useState(() => {
    if (!hasExisting) return "";
    const parts = [currentStatus.emoji, currentStatus.text].filter(Boolean);
    return parts.join(" ");
  });
  const [duration, setDuration] = useState("4h");
  const [error, setError] = useState("");

  const parsed = parseStatusInput(rawInput);
  const textLen = parsed.text.length;
  const overLimit = textLen > STATUS_MAX_TEXT_LENGTH;

  const handlePresetClick = (preset) => {
    setRawInput(`${preset.emoji} ${preset.text}`);
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const result = validateStatusDraft({
      emoji: parsed.emoji,
      text: parsed.text,
      duration,
    });
    if (!result.valid) {
      setError(result.error);
      return;
    }

    setError("");
    const saved = await setUserStatus(result.payload);
    if (saved) {
      onClose?.();
    }
  };

  const handleClear = async () => {
    setError("");
    const ok = await clearUserStatus();
    if (ok) {
      onClose?.();
    }
  };

  const errorId = error ? "set-status-error" : undefined;

  return (
    <form onSubmit={handleSubmit} noValidate className="p-5 space-y-5">
      {/* Preset chips */}
      <div className="space-y-2">
        <span className="block font-mono text-[11px] uppercase tracking-[0.14em] text-muted">
          Quick presets
        </span>
        <div className="flex flex-wrap gap-2">
          {STATUS_PRESETS.map((preset) => {
            const isSelected =
              parsed.emoji === preset.emoji &&
              parsed.text.toLowerCase() === preset.text.toLowerCase();
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => handlePresetClick(preset)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  isSelected
                    ? "bg-violet/20 border-violet text-text"
                    : "bg-void/60 border-rim text-text/90 hover:border-violet/45 hover:bg-surface"
                }`}
              >
                <span aria-hidden="true">{preset.emoji}</span>
                <span>{preset.text}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom status input (emoji + short text) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="status-custom-input"
            className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted"
          >
            Custom status
          </label>
          <span
            className={`font-mono text-[11px] ${
              overLimit ? "text-danger" : "text-muted"
            }`}
          >
            {textLen}/{STATUS_MAX_TEXT_LENGTH}
          </span>
        </div>
        <div className="relative flex items-center">
          {parsed.emoji && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute left-3 text-base leading-none"
            >
              {parsed.emoji}
            </span>
          )}
          <input
            id="status-custom-input"
            type="text"
            autoFocus
            disabled={isUpdatingStatus}
            value={rawInput}
            onChange={(e) => {
              setRawInput(e.target.value);
              if (error) setError("");
            }}
            placeholder="Paste an emoji or type a status..."
            aria-invalid={error || overLimit ? "true" : undefined}
            aria-describedby={errorId}
            className={`w-full min-h-[44px] rounded-xl bg-void/70 border py-2.5 pr-3.5 text-sm text-text placeholder:text-muted/75 focus-visible:outline-2 focus-visible:outline-offset-2 ${
              parsed.emoji ? "pl-10" : "pl-3.5"
            } ${
              error || overLimit
                ? "border-danger focus-visible:outline-danger"
                : "border-rim hover:border-violet/45 focus-visible:outline-violet"
            }`}
          />
        </div>
        <p className="font-mono text-[11px] text-muted">
          Type or paste a leading emoji plus up to {STATUS_MAX_TEXT_LENGTH} characters.
        </p>
      </div>

      {/* Duration selector */}
      <div className="space-y-2">
        <span
          id="status-duration-label"
          className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-muted"
        >
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          Clear after
        </span>
        <div
          role="radiogroup"
          aria-labelledby="status-duration-label"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2"
        >
          {STATUS_DURATIONS.map((opt) => {
            const active = duration === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={isUpdatingStatus}
                onClick={() => setDuration(opt.id)}
                className={`min-h-[44px] rounded-xl border px-3 text-xs font-mono font-medium transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet ${
                  active
                    ? "bg-violet-button border-violet text-white"
                    : "bg-void/60 border-rim text-muted hover:text-text hover:border-violet/40"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline validation error (danger + icon + text, never crimson) */}
      {error && (
        <p
          id={errorId}
          role="alert"
          data-status-error
          className="inline-flex items-center gap-1.5 text-xs font-medium text-danger"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {/* Actions */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2 border-t border-rim">
        {hasExisting ? (
          <Button
            type="button"
            variant="danger"
            disabled={isUpdatingStatus}
            onClick={handleClear}
            className="w-full sm:w-auto min-h-[44px]"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>Clear</span>
          </Button>
        ) : (
          <span className="hidden sm:block" />
        )}

        <div className="flex items-center gap-2 sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            disabled={isUpdatingStatus}
            onClick={onClose}
            className="flex-1 sm:flex-none min-h-[44px]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={isUpdatingStatus}
            disabled={isUpdatingStatus}
            className="flex-1 sm:flex-none min-h-[44px]"
          >
            {isUpdatingStatus ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </form>
  );
};

const SetStatusModal = ({ isOpen, onClose, currentStatus }) => {
  return (
    <ModalDialog
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="set-status-title"
      maxWidthClass="max-w-md"
    >
      <div className="bg-surface border border-rim rounded-2xl w-full shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-rim flex items-center justify-between gap-3">
          <div>
            <h2 id="set-status-title" className="font-display text-base font-semibold text-text">
              Set status
            </h2>
            <p className="text-xs text-muted">
              Visible only to your accepted friends.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close status sheet"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-muted hover:text-text hover:bg-void/60 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {isOpen && (
          <SetStatusForm currentStatus={currentStatus} onClose={onClose} />
        )}
      </div>
    </ModalDialog>
  );
};

export default SetStatusModal;
