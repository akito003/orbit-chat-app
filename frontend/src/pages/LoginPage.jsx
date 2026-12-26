import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSignIn } from "@clerk/react/legacy";
import { animate } from "animejs";
import { axiosInstance } from "../lib/axios.js";
import {
  handleSignInOutcome,
  isExpiredSignInError,
  resendClientTrustCode,
  submitClientTrustCode,
} from "../lib/clerkLoginFlow.js";
import { staggerList } from "../lib/motion.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { useIsomorphicLayoutEffect } from "../lib/useIsomorphicLayoutEffect.js";
import { APP_NAME } from "../lib/brand.js";
import { AuthOtpStep, AuthShell } from "../components/auth/index.js";
import GoogleIcon from "../components/GoogleIcon.jsx";
import { Button, TextField } from "../components/ui/index.js";
import { AlertCircle, Eye, EyeOff, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";

const LoginPage = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    email: "",
    password: "",
  });
  const [fieldErrors, setFieldErrors] = useState({
    email: "",
    password: "",
    code: "",
  });
  const [pendingVerification, setPendingVerification] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [verificationTarget, setVerificationTarget] = useState("");
  const [emailAddressId, setEmailAddressId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const formCardRef = useRef(null);
  const shakeAnimRef = useRef(null);
  const { isLoaded, signIn, setActive } = useSignIn();
  const navigate = useNavigate();
  const reducedMotion = usePrefersReducedMotion();

  // Staggered entrance animation for form fields on mount and step switch
  useIsomorphicLayoutEffect(() => {
    const card = formCardRef.current;
    if (!card) return;
    const items = card.querySelectorAll("[data-form-stagger]");
    if (items.length === 0) return;

    const handle = staggerList(items, {
      distance: 10,
      duration: 380,
      step: 55,
      start: 60,
      reducedMotion,
    });

    return () => {
      handle?.cancel?.();
      shakeAnimRef.current?.cancel?.();
    };
  }, [pendingVerification, reducedMotion]);

  const triggerErrorShake = () => {
    const el = formCardRef.current;
    if (!el || reducedMotion) return;
    shakeAnimRef.current?.cancel?.();
    shakeAnimRef.current = animate(el, {
      translateX: [0, -8, 8, -5, 5, 0],
      duration: 360,
      ease: "inOutQuad",
    });
  };

  const applyOutcome = (outcome) => {
    if (outcome.status === "complete") {
      toast.success("Welcome back!");
      navigate("/");
      return;
    }

    if (outcome.status === "needs_email_verification") {
      setEmailAddressId(outcome.emailAddressId);
      setVerificationTarget(outcome.safeIdentifier);
      setVerificationCode("");
      setFieldErrors({ email: "", password: "", code: "" });
      setPendingVerification(true);
      toast.success("Verification code sent to your email!");
      return;
    }

    triggerErrorShake();
    toast.error(outcome.message || "Unable to complete sign in");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {
      email: !formData.email.trim() ? "Enter your email address" : "",
      password: !formData.password ? "Enter your password" : "",
      code: "",
    };

    if (nextErrors.email || nextErrors.password) {
      setFieldErrors(nextErrors);
      triggerErrorShake();
      toast.error("Please fill in all fields");
      return;
    }

    setFieldErrors({ email: "", password: "", code: "" });

    if (!isLoaded) {
      toast.error("Authentication service is loading. Please wait a moment.");
      return;
    }

    setIsLoading(true);
    const normalizedEmail = formData.email.trim().toLowerCase();
    const password = formData.password;

    try {
      const result = await signIn.create({
        identifier: normalizedEmail,
        password,
      });

      const outcome = await handleSignInOutcome({
        result,
        signIn,
        setActive,
        fallbackEmail: normalizedEmail,
      });
      applyOutcome(outcome);
    } catch (err) {
      const clerkErrorCode = err?.errors?.[0]?.code;
      const isMigrationEligible =
        clerkErrorCode === "form_identifier_not_found" ||
        clerkErrorCode === "strategy_for_user_invalid";

      if (isMigrationEligible) {
        try {
          const migrateRes = await axiosInstance.post("/auth/migrate-login", {
            email: normalizedEmail,
            password,
          });
          const ticket = migrateRes.data?.ticket;
          if (!ticket) {
            setFieldErrors({
              email: "",
              password: "Invalid email or password",
              code: "",
            });
            triggerErrorShake();
            toast.error("Invalid email or password");
            return;
          }

          const ticketResult = await signIn.create({
            strategy: "ticket",
            ticket,
          });

          const outcome = await handleSignInOutcome({
            result: ticketResult,
            signIn,
            setActive,
            fallbackEmail: normalizedEmail,
          });
          applyOutcome(outcome);
          return;
        } catch (migrateErr) {
          const migrateMessage =
            migrateErr?.response?.data?.message ||
            migrateErr?.errors?.[0]?.longMessage ||
            migrateErr?.errors?.[0]?.message ||
            "Invalid email or password";
          setFieldErrors({ email: "", password: migrateMessage, code: "" });
          triggerErrorShake();
          toast.error(migrateMessage);
          return;
        }
      }

      console.error(
        "Clerk sign-in error:",
        err?.errors?.[0]?.code || err?.message
      );
      const message =
        err?.errors?.[0]?.longMessage ||
        err?.errors?.[0]?.message ||
        err?.message ||
        "Invalid email or password";
      setFieldErrors({ email: "", password: message, code: "" });
      triggerErrorShake();
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCancelVerification = () => {
    setPendingVerification(false);
    setVerificationCode("");
    setVerificationTarget("");
    setEmailAddressId(null);
    setFieldErrors({ email: "", password: "", code: "" });
    setIsResending(false);
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    if (!verificationCode.trim()) {
      setFieldErrors((prev) => ({
        ...prev,
        code: "Enter the verification code from your email",
      }));
      triggerErrorShake();
      toast.error("Please enter the verification code");
      return;
    }

    setFieldErrors((prev) => ({ ...prev, code: "" }));

    if (!isLoaded) {
      toast.error("Authentication service is loading. Please wait a moment.");
      return;
    }

    setIsLoading(true);
    try {
      const outcome = await submitClientTrustCode({
        code: verificationCode,
        signIn,
        setActive,
      });

      if (outcome.status === "complete") {
        toast.success("Welcome back!");
        navigate("/");
      } else {
        setFieldErrors((prev) => ({
          ...prev,
          code: outcome.message || "Verification incomplete",
        }));
        triggerErrorShake();
        toast.error(outcome.message || "Verification incomplete");
      }
    } catch (err) {
      console.error(
        "Clerk verification error:",
        err?.errors?.[0]?.code || err?.message
      );
      if (isExpiredSignInError(err)) {
        handleCancelVerification();
        toast.error("Your sign-in attempt expired. Please sign in again.");
        return;
      }
      const message =
        err?.errors?.[0]?.longMessage ||
        err?.errors?.[0]?.message ||
        err?.message ||
        "Invalid verification code";
      setFieldErrors((prev) => ({ ...prev, code: message }));
      triggerErrorShake();
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!isLoaded || isResending || isLoading) return;

    setIsResending(true);
    try {
      await resendClientTrustCode({ signIn, emailAddressId });
      setFieldErrors((prev) => ({ ...prev, code: "" }));
      toast.success("Verification code resent!");
    } catch (err) {
      console.error(
        "Clerk resend error:",
        err?.errors?.[0]?.code || err?.message
      );
      if (isExpiredSignInError(err)) {
        handleCancelVerification();
        toast.error("Your sign-in attempt expired. Please sign in again.");
        return;
      }
      const message =
        err?.errors?.[0]?.longMessage ||
        err?.errors?.[0]?.message ||
        err?.message ||
        "Failed to resend verification code";
      toast.error(message);
    } finally {
      setIsResending(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!isLoaded) {
      toast.error("Authentication service is loading. Please wait a moment.");
      return;
    }

    setIsGoogleLoading(true);
    try {
      await signIn.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: "/sso-callback",
        redirectUrlComplete: "/",
      });
    } catch (err) {
      console.error("Google sign-in error:", err);
      const message =
        err?.errors?.[0]?.longMessage ||
        err?.errors?.[0]?.message ||
        err?.message ||
        "Google sign-in failed. Please try again.";
      triggerErrorShake();
      toast.error(message);
      setIsGoogleLoading(false);
    }
  };

  const passwordErrorId = fieldErrors.password ? "login-password-error" : undefined;

  return (
    <AuthShell
      heroTitle={APP_NAME}
      heroSubtitle="FAST, PRIVATE MESSAGING — BUILT FOR REAL CONVERSATIONS."
      formCardRef={formCardRef}
    >
      {/* Form header */}
      <div className="space-y-1.5" data-form-stagger>
        {pendingVerification && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-violet/40 bg-violet/15 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-text mb-1">
            <ShieldCheck className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
            <span>2FA · Email Code</span>
          </div>
        )}
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-text">
          {pendingVerification ? "Verify Sign-In" : "Welcome back"}
        </h2>
        <p className="text-sm text-muted">
          {pendingVerification
            ? `Enter the code sent to ${verificationTarget}`
            : `Sign in to continue to ${APP_NAME}.`}
        </p>
      </div>

      {pendingVerification ? (
        <AuthOtpStep
          id="login-otp"
          label="Verification Code"
          code={verificationCode}
          onCodeChange={(value) => {
            setVerificationCode(value);
            if (fieldErrors.code) {
              setFieldErrors((prev) => ({ ...prev, code: "" }));
            }
          }}
          onSubmit={handleVerifyCode}
          submitLabel="Verify & Sign in"
          loadingLabel="Verifying..."
          error={fieldErrors.code}
          isLoading={isLoading}
          isResending={isResending}
          onResend={handleResendCode}
          resendLabel="Resend code"
          onBack={handleCancelVerification}
          backLabel="Back to Sign In"
        />
      ) : (
        <>
          <div data-form-stagger>
            <Button
              type="button"
              variant="ghost"
              loading={isGoogleLoading}
              disabled={isGoogleLoading || !isLoaded}
              onClick={handleGoogleSignIn}
              className="w-full min-h-[44px]"
            >
              {isGoogleLoading ? (
                "Connecting to Google..."
              ) : (
                <>
                  <GoogleIcon />
                  <span>Continue with Google</span>
                </>
              )}
            </Button>
          </div>

          <div data-form-stagger className="relative flex items-center gap-3">
            <div className="h-px flex-1 bg-rim" />
            <span className="font-mono text-[11px] uppercase tracking-widest text-muted">
              or
            </span>
            <div className="h-px flex-1 bg-rim" />
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div data-form-stagger>
              <TextField
                id="login-email"
                label="Email Address"
                type="email"
                autoComplete="email"
                inputMode="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={(e) => {
                  setFormData({ ...formData, email: e.target.value });
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: "" }));
                  }
                }}
                error={fieldErrors.email}
                inputClassName="min-h-[44px]"
                required
              />
            </div>

            <div data-form-stagger className="flex flex-col gap-1.5">
              <label
                htmlFor="login-password"
                className="text-xs font-mono font-medium uppercase tracking-wider text-muted"
              >
                Password
                <span className="ml-1 text-danger" aria-hidden="true">
                  *
                </span>
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  aria-invalid={fieldErrors.password ? "true" : undefined}
                  aria-describedby={passwordErrorId}
                  value={formData.password}
                  onChange={(e) => {
                    setFormData({ ...formData, password: e.target.value });
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: "" }));
                    }
                  }}
                  className={`w-full min-h-[44px] rounded-xl bg-surface pl-3.5 pr-12 py-2.5 text-sm text-text placeholder:text-muted/75 border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
                    fieldErrors.password
                      ? "border-danger focus-visible:outline-danger"
                      : "border-rim hover:border-violet/40 focus-visible:outline-violet"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute right-0 top-0 flex h-full min-w-[44px] items-center justify-center rounded-r-xl text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-violet cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p
                  id={passwordErrorId}
                  role="alert"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-danger"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{fieldErrors.password}</span>
                </p>
              )}
            </div>

            <div data-form-stagger className="pt-1">
              <Button
                type="submit"
                variant="primary"
                loading={isLoading}
                disabled={isLoading || isGoogleLoading}
                className="w-full min-h-[44px]"
              >
                {isLoading ? "Signing in..." : "Sign in"}
              </Button>
            </div>
          </form>
        </>
      )}

      <div data-form-stagger className="pt-1 text-center">
        <p className="text-xs text-muted">
          Don&apos;t have an account?{" "}
          <Link
            to="/signup"
            className="inline-flex min-h-[44px] items-center font-medium text-violet-300 hover:text-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded-md px-1"
          >
            Create an account
          </Link>
        </p>
      </div>
    </AuthShell>
  );
};

export default LoginPage;
