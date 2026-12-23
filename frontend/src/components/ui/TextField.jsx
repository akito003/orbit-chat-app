import { useId } from "react";

const TextField = ({
  id,
  label,
  error,
  hint,
  type = "text",
  autoComplete,
  inputMode,
  required = false,
  disabled = false,
  className = "",
  inputClassName = "",
  ...props
}) => {
  const generatedId = useId();
  const fieldId = id || generatedId;
  const hintId = hint ? `${fieldId}-hint` : null;
  const errorId = error ? `${fieldId}-error` : null;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const hasError = Boolean(error);

  return (
    <div className={`flex flex-col gap-1.5 ${className}`.trim()}>
      {label && (
        <label
          htmlFor={fieldId}
          className="text-xs font-mono font-medium uppercase tracking-wider text-muted"
        >
          {label}
          {required && (
            <span className="ml-1 text-danger" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <input
        id={fieldId}
        type={type}
        autoComplete={autoComplete}
        inputMode={inputMode}
        required={required}
        disabled={disabled}
        aria-invalid={hasError ? "true" : undefined}
        aria-describedby={describedBy}
        className={`w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm text-text placeholder:text-muted/70 border transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 ${
          hasError
            ? "border-danger focus-visible:outline-danger"
            : "border-line hover:border-text/25 focus-visible:outline-acid"
        } ${inputClassName}`.trim()}
        {...props}
      />

      {hint && (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
};

export default TextField;
