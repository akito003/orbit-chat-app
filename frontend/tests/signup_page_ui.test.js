/**
 * Automated Verification Suite for Redesigned SignUpPage & Shared Auth Components:
 * - Real SSR rendering of SignUpPage, PasswordStrengthMeter, and AuthOtpStep
 * - Exact field order, labels, autoComplete, inputMode, password toggle aria-label/aria-pressed
 * - Password strength meter levels & aria-live polite announcements (visual-only)
 * - Verification step rendering (mono numeric OTP, error, loading, resend, change email)
 * - Google button, Sign in link, min-h-dvh mobile safety, zero emoji icons
 * - Shared AuthShell + LoginPage compatibility
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendRoot = path.resolve(__dirname, "..");

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${label}`);
    failed++;
  }
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: SIGN UP PAGE REDESIGN TEST SUITE");
  console.log("=================================================\n");

  const signUpSrc = fs.readFileSync(
    path.join(frontendRoot, "src/pages/SignUpPage.jsx"),
    "utf8"
  );
  const meterSrc = fs.readFileSync(
    path.join(frontendRoot, "src/components/auth/PasswordStrengthMeter.jsx"),
    "utf8"
  );
  const shellSrc = fs.readFileSync(
    path.join(frontendRoot, "src/components/auth/AuthShell.jsx"),
    "utf8"
  );

  const vite = await createViteServer({
    root: frontendRoot,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    plugins: [
      {
        name: "mock-clerk-legacy-signup",
        enforce: "pre",
        transform(code, id) {
          if (id.includes("SignUpPage.jsx") || id.includes("LoginPage.jsx")) {
            return code
              .replace(
                'import { useSignUp, useSignIn } from "@clerk/react/legacy";',
                `const useSignUp = () => ({ isLoaded: true, signUp: { create: async () => ({}), prepareEmailAddressVerification: async () => ({}), attemptEmailAddressVerification: async () => ({}) }, setActive: async () => {} });
                 const useSignIn = () => ({ isLoaded: true, signIn: { create: async () => ({}), authenticateWithRedirect: async () => {} }, setActive: async () => {} });`
              )
              .replace(
                'import { useSignIn } from "@clerk/react/legacy";',
                'const useSignIn = () => ({ isLoaded: true, signIn: { create: async () => ({}), authenticateWithRedirect: async () => {} }, setActive: async () => {} });'
              );
          }
          return null;
        },
      },
    ],
  });

  try {
    const { default: SignUpPage } = await vite.ssrLoadModule(
      "/src/pages/SignUpPage.jsx"
    );
    const { default: LoginPage } = await vite.ssrLoadModule(
      "/src/pages/LoginPage.jsx"
    );
    const {
      AuthOtpStep,
      PasswordStrengthMeter,
      evaluatePasswordStrength,
    } = await vite.ssrLoadModule("/src/components/auth/index.js");

    // 1. SSR render of SignUpPage
    console.log("TEST 1: SignUpPage SSR layout, field order, labels & accessibility");
    const html = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/signup"] },
        React.createElement(SignUpPage)
      )
    );

    const nameIdx = html.indexOf('id="signup-name"');
    const emailIdx = html.indexOf('id="signup-email"');
    const passIdx = html.indexOf('id="signup-password"');
    const meterIdx = html.indexOf('data-strength-score=');
    const createBtnIdx = html.indexOf("Create account");
    const orIdx = html.indexOf(">OR<");
    const googleIdx = html.indexOf("Continue with Google");
    const loginLinkIdx = html.indexOf('href="/login"');

    assert(
      html.includes("Join Orbit") &&
        html.includes("CREATE ACCOUNT") &&
        html.includes("min-h-dvh") &&
        html.includes("overflow-x-hidden") &&
        html.includes("glass"),
      "SignUpPage renders 'Join Orbit', 'CREATE ACCOUNT' tag, min-h-dvh AuthShell, and GlassPanel"
    );

    assert(
      nameIdx > -1 &&
        emailIdx > nameIdx &&
        passIdx > emailIdx &&
        meterIdx > passIdx &&
        createBtnIdx > meterIdx &&
        orIdx > createBtnIdx &&
        googleIdx > orIdx &&
        loginLinkIdx > googleIdx,
      "SignUpPage renders fields and actions in exact required order"
    );

    assert(
      html.includes('<label for="signup-name"') &&
        html.includes('autoComplete="name"') &&
        html.includes('<label for="signup-email"') &&
        html.includes('autoComplete="email"') &&
        html.includes('inputMode="email"') &&
        html.includes('<label for="signup-password"') &&
        html.includes('autoComplete="new-password"') &&
        html.includes('aria-label="Show password"') &&
        html.includes('aria-pressed="false"') &&
        html.includes("min-w-[44px]") &&
        html.includes("min-h-[44px]"),
      "All signup fields have real labels, autocomplete/inputMode, accessible password toggle, and >=44px targets"
    );

    assert(
      html.includes("bg-violet-button") &&
        html.includes("text-white") &&
        html.includes("shadow-hard") &&
        html.includes("Already on Orbit?") &&
        html.includes("Sign in"),
      "Create account uses violet-button fill with white text and corona hard shadow, and links to /login"
    );

    // 2. Password strength meter heuristic & live region
    console.log("\nTEST 2: PasswordStrengthMeter levels & screen-reader live region");
    assert(
      evaluatePasswordStrength("").score === 0 &&
        evaluatePasswordStrength("").label === "" &&
        evaluatePasswordStrength("Ab1!").score === 1 &&
        evaluatePasswordStrength("Ab1!").label === "weak" &&
        evaluatePasswordStrength("abcdefgh").score === 1 &&
        evaluatePasswordStrength("abcdefgh").label === "weak" &&
        evaluatePasswordStrength("Abcdefgh").score === 2 &&
        evaluatePasswordStrength("Abcdefgh").label === "ok" &&
        evaluatePasswordStrength("Abcdefg1").score === 3 &&
        evaluatePasswordStrength("Abcdefg1").label === "good" &&
        evaluatePasswordStrength("Abcdefg1!").score === 4 &&
        evaluatePasswordStrength("Abcdefg1!").label === "strong",
      "evaluatePasswordStrength scores empty, weak, ok, good, and strong accurately"
    );

    const meterStrongHtml = renderToStaticMarkup(
      React.createElement(PasswordStrengthMeter, { password: "Abcdefg1!" })
    );
    assert(
      meterStrongHtml.includes('data-strength-score="4"') &&
        meterStrongHtml.includes('aria-live="polite"') &&
        meterStrongHtml.includes("strong") &&
        (meterStrongHtml.match(/data-strength-segment=/g) || []).length === 4,
      "PasswordStrengthMeter renders 4 segments and polite aria-live label"
    );

    // 3. Verification step rendering (AuthOtpStep)
    console.log("\nTEST 3: AuthOtpStep verification step rendering");
    const otpHtml = renderToStaticMarkup(
      React.createElement(AuthOtpStep, {
        id: "signup-otp",
        label: "Verification Code",
        code: "123",
        onCodeChange: () => {},
        onSubmit: (e) => e.preventDefault(),
        submitLabel: "Verify & Complete",
        error: "Invalid verification code",
        isLoading: false,
        isResending: false,
        onResend: () => {},
        resendLabel: "Resend code",
        onBack: () => {},
        backLabel: "Change email",
      })
    );
    assert(
      otpHtml.includes('<label for="signup-otp"') &&
        otpHtml.includes('autoComplete="one-time-code"') &&
        otpHtml.includes('inputMode="numeric"') &&
        otpHtml.includes("font-mono text-2xl") &&
        otpHtml.includes('aria-invalid="true"') &&
        otpHtml.includes('aria-describedby="signup-otp-error"') &&
        otpHtml.includes('role="alert"') &&
        otpHtml.includes("Invalid verification code") &&
        otpHtml.includes("Resend code") &&
        otpHtml.includes("Change email"),
      "AuthOtpStep renders mono numeric input, error alert wired with aria-describedby, resend, and change email"
    );

    const otpLoadingHtml = renderToStaticMarkup(
      React.createElement(AuthOtpStep, {
        id: "signup-otp",
        code: "123456",
        onCodeChange: () => {},
        onSubmit: (e) => e.preventDefault(),
        isLoading: true,
        onResend: () => {},
        onBack: () => {},
      })
    );
    assert(
      otpLoadingHtml.includes('aria-busy="true"') &&
        otpLoadingHtml.includes('disabled=""') &&
        otpLoadingHtml.includes("<progress"),
      "AuthOtpStep renders loading spinner and disables controls while verifying"
    );

    // 4. LoginPage still renders cleanly through shared AuthShell
    console.log("\nTEST 4: LoginPage compatibility through shared AuthShell");
    const loginHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/login"] },
        React.createElement(LoginPage)
      )
    );
    assert(
      loginHtml.includes("Orbit") &&
        loginHtml.includes("Welcome back") &&
        loginHtml.includes('id="login-email"') &&
        loginHtml.includes('id="login-password"') &&
        loginHtml.includes("min-h-dvh") &&
        loginHtml.includes("glass"),
      "LoginPage renders intact through shared AuthShell"
    );
  } finally {
    await vite.close();
  }

  // 5. Behavior preservation, motion & emoji checks
  console.log("\nTEST 5: Preserved Clerk flows, motion guards & emoji-free icons");
  assert(
    signUpSrc.includes("signUp.create") &&
      signUpSrc.includes("signUp.prepareEmailAddressVerification") &&
      signUpSrc.includes("signUp.attemptEmailAddressVerification") &&
      signUpSrc.includes("setActive") &&
      signUpSrc.includes('strategy: "oauth_google"') &&
      signUpSrc.includes('redirectUrl: "/sso-callback"') &&
      signUpSrc.includes('navigate("/")') &&
      signUpSrc.includes("formData.password.length < 8") &&
      signUpSrc.includes("handleResendCode") &&
      signUpSrc.includes("handleChangeEmail"),
    "All Clerk sign-up, OTP, resend, change-email, Google OAuth, and validation rules are preserved"
  );

  assert(
    signUpSrc.includes("fadeAndRise") &&
      signUpSrc.includes("staggerList") &&
      signUpSrc.includes("usePrefersReducedMotion()") &&
      signUpSrc.includes("triggerErrorShake") &&
      meterSrc.includes("usePrefersReducedMotion()") &&
      meterSrc.includes("anim?.cancel?.()") &&
      shellSrc.includes("min-h-dvh"),
    "Motion helpers and strength-meter animation respect prefers-reduced-motion with cleanup"
  );

  assert(
    !/[\u{1F300}-\u{1FAFF}]/u.test(signUpSrc) &&
      !/[\u{1F300}-\u{1FAFF}]/u.test(meterSrc) &&
      !/[\u{1F300}-\u{1FAFF}]/u.test(shellSrc),
    "No emoji characters used as icons in signup or shared auth components"
  );

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exitCode = 1;
});
