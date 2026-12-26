import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSignUp, useSignIn } from "@clerk/react/legacy";
import { animate } from "animejs";
import {
  fadeAndRise,
  staggerList,
} from "../lib/motion.js";
import { usePrefersReducedMotion } from "../lib/useMediaQuery.js";
import { useIsomorphicLayoutEffect } from "../lib/useIsomorphicLayoutEffect.js";
import { APP_NAME } from "../lib/brand.js";
import {
  AuthOtpStep,
  AuthShell,
  PasswordStrengthMeter,
} from "../components/auth/index.js";
import GoogleIcon from "../components/GoogleIcon.jsx";
import { Button, TextField } from "../components/ui/index.js";
import { AlertCircle, Eye, EyeOff, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";

const SignUpPage = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    password: "",
  });
  const [fieldErrors, setFieldErrors] = useState({
    fullName: "",
    email: "",
    password: "",
    code: "",
  });
  const [pendingVerification, setPendingVerification] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const formCardRef = useRef(null);
  const stepRef = useRef(null);
  const shakeAnimRef = useRef(null);

  const { isLoaded: isSignUpLoaded, signUp, setActive } = useSignUp();
  const { isLoaded: isSignInLoaded, signIn } = useSignIn();
  const navigate = useNavigate();
  const reducedMotion = usePrefersReducedMotion();

  // Staggered entrance for fields / single fade-and-rise for verification step (no double-animation)
  useIsomorphicLayoutEffect(() => {
    const cleanups = [];
    const card = formCardRef.current;
    if (card) {
      if (pendingVerification && stepRef.current) {
        cleanups.push(
          fadeAndRise(stepRef.current, {
            distance: 12,
            duration: 360,
            delay: 20,
            reducedMotion,
          })
        );
      } else {
        const items = card.querySelectorAll("[data-form-stagger]");
        if (items.length > 0) {
          cleanups.push(
            staggerList(items, {
              distance: 10,
              duration: 380,
              step: 55,
              start: 50,
              reducedMotion,
            })
          );
        }
      }
    }

    return () => {
      for (const h of cleanups) h?.cancel?.();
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

  const validateForm = () => {
    const nextErrors = {
      fullName: "",
      email: "",
      password: "",
      code: "",
    };

    if (!formData.fullName.trim()) {
      nextErrors.fullName = "Full name is required";
      setFieldErrors(nextErrors);
      triggerErrorShake();
      toast.error("Full name is required");
      return false;
    }
    if (!formData.email.trim()) {
      nextErrors.email = "Email is required";
      setFieldErrors(nextErrors);
      triggerErrorShake();
      toast.error("Email is required");
      return false;
    }
    if (!/\S+@\S+\.\S+/.test(formData.email)) {
      nextErrors.email = "Invalid email format";
      setFieldErrors(nextErrors);
      triggerErrorShake();
      toast.error("Invalid email format");
      return false;
    }
    if (!formData.password) {
      nextErrors.password = "Password is required";
      setFieldErrors(nextErrors);
      triggerErrorShake();
      toast.error("Password is required");
      return false;
    }
    if (formData.password.length < 8) {
      nextErrors.password = "Password must be at least 8 characters";
      setFieldErrors(nextErrors);
      triggerErrorShake();
      toast.error("Password must be at least 8 characters");
      return false;
    }

    setFieldErrors(nextErrors);
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (validateForm() !== true) return;

    if (!isSignUpLoaded) {
      toast.error("Authentication service is loading. Please wait a moment.");
      return;
    }

    setIsLoading(true);
    try {
      const parts = formData.fullName.trim().split(" ");
      const firstName = parts[0] || "";
      const lastName = parts.slice(1).join(" ") || "";

      await signUp.create({
        emailAddress: formData.email.trim(),
        password: formData.password,
        firstName,
        lastName,
      });

      // Prepare email verification if required by Clerk configuration
      await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
      setVerificationCode("");
      setFieldErrors({ fullName: "", email: "", password: "", code: "" });
      setPendingVerification(true);
      toast.success("Verification code sent to your email!");
    } catch (err) {
      console.error("Clerk sign-up error:", err);
      const message =
        err?.errors?.[0]?.longMessage ||
        err?.errors?.[0]?.message ||
        err?.message ||
        "Sign up failed. Please try again.";
      setFieldErrors((prev) => ({ ...prev, email: message }));
      triggerErrorShake();
      toast.error(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    if (!verificationCode.trim()) {
      setFieldErrors((prev) => ({
        ...prev,
        code: "Please enter the verification code",
      }));
      triggerErrorShake();
      toast.error("Please enter the verification code");
      return;
    }

    setFieldErrors((prev) => ({ ...prev, code: "" }));

    if (!isSignUpLoaded) return;

    setIsLoading(true);
    try {
      const completeSignUp = await signUp.attemptEmailAddressVerification({
        code: verificationCode.trim(),
      });

      if (completeSignUp.status === "complete") {
        await setActive({ session: completeSignUp.createdSessionId });
        toast.success("Account created successfully!");
        navigate("/");
      } else {
        console.warn("Clerk verification status:", completeSignUp.status);
        const msg = `Verification status: ${completeSignUp.status}`;
        setFieldErrors((prev) => ({ ...prev, code: msg }));
        triggerErrorShake();
        toast.error(msg);
      }
    } catch (err) {
      console.error("Clerk code verification error:", err);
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
    if (!isSignUpLoaded || isResending || isLoading) return;

    setIsResending(true);
    try {
      await signUp.prepareEmailAddressVerification({ strategy: "email_code" });
      setFieldErrors((prev) => ({ ...prev, code: "" }));
      toast.success("Verification code resent!");
    } catch (err) {
      console.error("Clerk resend error:", err);
      const message =
        err?.errors?.[0]?.longMessage ||
        err?.errors?.[0]?.message ||
        err?.message ||
        "Failed to resend verification code";
      triggerErrorShake();
      toast.error(message);
    } finally {
      setIsResending(false);
    }
  };

  const handleChangeEmail = () => {
    setPendingVerification(false);
    setVerificationCode("");
    setFieldErrors((prev) => ({ ...prev, code: "" }));
  };

  const handleGoogleSignUp = async () => {
    if (!isSignInLoaded) {
      toast.error("Authentication service is loading. Please wait a moment.");
      return;
    }

    setIsGoogleLoading(true);
    try {
      // Use signIn for OAuth since Clerk auto-creates accounts for new Google users
      await signIn.authenticateWithRedirect({
        strategy: "oauth_google",
        redirectUrl: "/sso-callback",
        redirectUrlComplete: "/",
      });
    } catch (err) {
      console.error("Google sign-up error:", err);
      const message =
        err?.errors?.[0]?.longMessage ||
        err?.errors?.[0]?.message ||
        err?.message ||
        "Google sign-up failed. Please try again.";
      triggerErrorShake();
      toast.error(message);
      setIsGoogleLoading(false);
    }
  };

  const passwordErrorId = fieldErrors.password ? "signup-password-error" : undefined;

  return (
    <AuthShell
      heroTitle={APP_NAME}
      heroSubtitle="FAST, PRIVATE MESSAGING — BUILT FOR REAL CONVERSATIONS."
      formCardRef={formCardRef}
    >
      <div ref={stepRef} className="space-y-6">
        {/* Form header */}
        <div className="space-y-1.5" {...(!pendingVerification ? { "data-form-stagger": "" } : {})}>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-violet/40 bg-violet/15 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-text mb-1">
            {pendingVerification ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5 text-violet-300" aria-hidden="true" />
                <span>Verify Email</span>
              </>
            ) : (
              <>
                <span className="h-1.5 w-1.5 rounded-full bg-crimson" aria-hidden="true" />
                <span>CREATE ACCOUNT</span>
              </>
            )}
          </div>

          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-text">
            {pendingVerification ? "Check your email" : `Join ${APP_NAME}`}
          </h2>

          <p className="text-sm text-muted">
            {pendingVerification
              ? `Enter the code sent to ${formData.email}`
              : "Start private conversations in seconds."}
          </p>
        </div>

        {pendingVerification ? (
          <AuthOtpStep
            id="signup-otp"
            label="Verification Code"
            code={verificationCode}
            onCodeChange={(value) => {
              setVerificationCode(value);
              if (fieldErrors.code) {
                setFieldErrors((prev) => ({ ...prev, code: "" }));
              }
            }}
            onSubmit={handleVerifyCode}
            submitLabel="Verify & Complete"
            loadingLabel="Verifying..."
            error={fieldErrors.code}
            isLoading={isLoading}
            isResending={isResending}
            onResend={handleResendCode}
            resendLabel="Resend code"
            onBack={handleChangeEmail}
            backLabel="Change email"
            staggerItems={false}
          />
        ) : (
          <>
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {/* 1. Full name */}
              <div data-form-stagger>
                <TextField
                  id="signup-name"
                  label="Full name"
                  type="text"
                  autoComplete="name"
                  placeholder="Alex Rivers"
                  value={formData.fullName}
                  onChange={(e) => {
                    setFormData({ ...formData, fullName: e.target.value });
                    if (fieldErrors.fullName) {
                      setFieldErrors((prev) => ({ ...prev, fullName: "" }));
                    }
                  }}
                  error={fieldErrors.fullName}
                  inputClassName="min-h-[44px]"
                  required
                />
              </div>

              {/* 2. Email */}
              <div data-form-stagger>
                <TextField
                  id="signup-email"
                  label="Email"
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

              {/* 3. Password + Strength meter */}
              <div data-form-stagger className="flex flex-col gap-1.5">
                <label
                  htmlFor="signup-password"
                  className="text-xs font-mono font-medium uppercase tracking-wider text-muted"
                >
                  Password
                  <span className="ml-1 text-danger" aria-hidden="true">
                    *
                  </span>
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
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

                <PasswordStrengthMeter password={formData.password} />
              </div>

              {/* 4. Primary Create account button (violet with 3px 3px 0 corona hard shadow) */}
              <div data-form-stagger className="pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  loading={isLoading}
                  disabled={isLoading || isGoogleLoading}
                  className="w-full min-h-[44px]"
                >
                  {isLoading ? "Creating account..." : "Create account"}
                </Button>
              </div>
            </form>

            {/* 5. OR divider */}
            <div data-form-stagger className="relative flex items-center gap-3">
              <div className="h-px flex-1 bg-rim" />
              <span className="font-mono text-[11px] uppercase tracking-widest text-muted">
                OR
              </span>
              <div className="h-px flex-1 bg-rim" />
            </div>

            {/* 6. Continue with Google ghost button */}
            <div data-form-stagger>
              <Button
                type="button"
                variant="ghost"
                loading={isGoogleLoading}
                disabled={isGoogleLoading || !isSignInLoaded}
                onClick={handleGoogleSignUp}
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
          </>
        )}

        {/* 7. Link to sign in */}
        <div
          className="pt-1 text-center"
          {...(!pendingVerification ? { "data-form-stagger": "" } : {})}
        >
          <p className="text-xs text-muted">
            Already on {APP_NAME}?{" "}
            <Link
              to="/login"
              className="inline-flex min-h-[44px] items-center font-medium text-violet-300 hover:text-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet rounded-md px-1"
            >
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </AuthShell>
  );
};

export default SignUpPage;
