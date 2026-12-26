import { ArrowLeft, RefreshCw } from "lucide-react";
import { Button, TextField } from "../ui/index.js";

const AuthOtpStep = ({
  id = "otp-code",
  label = "Verification Code",
  code,
  onCodeChange,
  onSubmit,
  submitLabel = "Verify & Sign in",
  loadingLabel = "Verifying...",
  error,
  isLoading = false,
  isResending = false,
  onResend,
  resendLabel = "Resend code",
  resendingLabel = "Resending...",
  onBack,
  backLabel = "Back to Sign In",
  submitClassName = "",
  staggerItems = true,
}) => {
  const staggerAttr = staggerItems ? { "data-form-stagger": "" } : {};
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <div {...staggerAttr}>
        <TextField
          id={id}
          label={label}
          type="text"
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={6}
          placeholder="123456"
          value={code}
          onChange={(e) => onCodeChange(e.target.value)}
          error={error}
          inputClassName="min-h-[56px] text-center font-mono text-2xl tracking-[0.4em] text-text"
          required
        />
      </div>

      <div {...staggerAttr}>
        <Button
          type="submit"
          variant="primary"
          loading={isLoading}
          disabled={isLoading || isResending}
          className={`w-full min-h-[44px] ${submitClassName}`.trim()}
        >
          {isLoading ? loadingLabel : submitLabel}
        </Button>
      </div>

      {(onResend || onBack) && (
        <div
          {...staggerAttr}
          className="flex flex-wrap items-center justify-between gap-2 pt-1"
        >
          {onResend ? (
            <button
              type="button"
              onClick={onResend}
              disabled={isLoading || isResending}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-xs font-mono text-violet-300 hover:text-text hover:underline disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded-lg cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isResending ? "animate-spin motion-reduce:animate-none" : ""}`}
                aria-hidden="true"
              />
              <span>{isResending ? resendingLabel : resendLabel}</span>
            </button>
          ) : (
            <span />
          )}

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              disabled={isLoading || isResending}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-xs font-mono text-muted hover:text-text disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{backLabel}</span>
            </button>
          )}
        </div>
      )}
    </form>
  );
};

export default AuthOtpStep;
