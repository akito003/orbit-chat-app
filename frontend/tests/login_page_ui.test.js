/**
 * Automated Verification Suite for Redesigned LoginPage & AuthImagePanel:
 * - Real SSR rendering of LoginPage (via mocked @clerk/react/legacy) and AuthImagePanel
 * - Form accessibility: labels, autoComplete, inputMode, password toggle aria-label/aria-pressed,
 *   inline error wiring, >=44px tap targets, no placeholder-only inputs
 * - OTP step rendering: mono-spaced numeric one-time-code input, resend & cancel controls
 * - Design tokens, obsidian/grain/single-glow background, adaptive bubble corners, motion guards
 * - Preserved auth behaviour checks (Google OAuth, legacy migration, client trust, sign-up link)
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
  console.log("   PULSE: LOGIN PAGE REDESIGN TEST SUITE");
  console.log("=================================================\n");

  const loginSrc = fs.readFileSync(
    path.join(frontendRoot, "src/pages/LoginPage.jsx"),
    "utf8"
  );
  const panelSrc = fs.readFileSync(
    path.join(frontendRoot, "src/components/AuthImagePanel.jsx"),
    "utf8"
  );

  // 1. SSR render tests for AuthImagePanel & LoginPage (default sign-in view)
  console.log("TEST 1: SSR render of AuthImagePanel & LoginPage sign-in view");
  const vite = await createViteServer({
    root: frontendRoot,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
    plugins: [
      {
        name: "mock-clerk-legacy",
        enforce: "pre",
        transform(code, id) {
          if (id.includes("LoginPage.jsx")) {
            return code.replace(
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
    const { default: AuthImagePanel } = await vite.ssrLoadModule(
      "/src/components/AuthImagePanel.jsx"
    );
    const { default: LoginPage } = await vite.ssrLoadModule(
      "/src/pages/LoginPage.jsx"
    );

    const panelHtml = renderToStaticMarkup(
      React.createElement(AuthImagePanel, {
        title: "Orbit",
        subtitle: "FAST, PRIVATE MESSAGING — BUILT FOR REAL CONVERSATIONS.",
      })
    );
    assert(
      panelHtml.includes("Orbit") &&
        panelHtml.includes("lowercase") &&
        panelHtml.includes("text-corona") &&
        panelHtml.includes("font-display") &&
        panelHtml.includes("font-mono") &&
        panelHtml.includes("data-orbit-motif") &&
        panelHtml.includes("data-orbit-dot") &&
        panelHtml.includes('stop-color="var(--color-crimson)"') &&
        panelHtml.includes('stop-color="var(--color-corona)"') &&
        panelHtml.includes("glass") &&
        panelHtml.includes("bg-outgoing") &&
        panelHtml.includes("rounded-bl-[6px]") &&
        panelHtml.includes("rounded-tl-[6px]") &&
        panelHtml.includes("rounded-br-[6px]") &&
        panelHtml.includes("rounded-t-[22px]") &&
        panelHtml.includes("data-typing-dot"),
      "AuthImagePanel renders lowercase Orbit wordmark with corona dot, eclipse SVG orbit motif, glass incoming & violet outgoing bubbles, and typing dots"
    );

    const loginHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/login"] },
        React.createElement(LoginPage)
      )
    );
    assert(
      loginHtml.includes("bg-void") &&
        loginHtml.includes("feTurbulence") &&
        loginHtml.includes("rgba(139,92,246,0.22)") &&
        loginHtml.includes("rgba(255,46,84,0.12)") &&
        loginHtml.includes("glass"),
      "LoginPage renders void background, inline SVG grain, violet + small crimson corner glow, and glass form panel"
    );

    assert(
      loginHtml.includes('<label for="login-email"') &&
        loginHtml.includes('id="login-email"') &&
        loginHtml.includes('type="email"') &&
        loginHtml.includes('autoComplete="email"') &&
        loginHtml.includes('inputMode="email"') &&
        loginHtml.includes('<label for="login-password"') &&
        loginHtml.includes('id="login-password"') &&
        loginHtml.includes('type="password"') &&
        loginHtml.includes('autoComplete="current-password"'),
      "LoginPage renders properly labelled Email and Password fields with autoComplete and inputMode"
    );

    assert(
      loginHtml.includes('aria-label="Show password"') &&
        loginHtml.includes('aria-pressed="false"') &&
        loginHtml.includes("min-w-[44px]") &&
        loginHtml.includes("min-h-[44px]"),
      "Password toggle exposes aria-label, aria-pressed, and >=44px tap target"
    );

    assert(
      loginHtml.includes("bg-violet-button") &&
        loginHtml.includes("shadow-hard") &&
        loginHtml.includes("Continue with Google") &&
        loginHtml.includes('href="/signup"') &&
        loginHtml.includes("Create an account"),
      "LoginPage renders violet-button primary button with corona hard shadow, Google sign-in, and /signup link"
    );

    assert(
      loginHtml.includes("grid-cols-1") &&
        loginHtml.includes("lg:grid-cols-[1.15fr_0.85fr]") &&
        loginHtml.includes("overflow-x-hidden"),
      "LoginPage uses mobile-first single column expanding to asymmetric desktop split with no horizontal overflow"
    );
  } finally {
    await vite.close();
  }

  // 2. Source checks for inline errors, OTP step, motion reduced-motion & cleanup, preserved flows
  console.log("\nTEST 2: OTP step, inline errors, motion reduced-motion & preserved auth flows");
  {
    const otpSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/auth/AuthOtpStep.jsx"),
      "utf8"
    );
    assert(
      loginSrc.includes('id="login-otp"') &&
        loginSrc.includes('label="Verification Code"') &&
        otpSrc.includes('autoComplete="one-time-code"') &&
        otpSrc.includes('inputMode="numeric"') &&
        otpSrc.includes("font-mono text-2xl") &&
        loginSrc.includes('resendLabel="Resend code"') &&
        loginSrc.includes('backLabel="Back to Sign In"') &&
        otpSrc.includes("disabled={isLoading || isResending}"),
      "OTP step configures large mono numeric one-time-code input with resend and cancel controls"
    );

    assert(
      loginSrc.includes('error={fieldErrors.email}') &&
        loginSrc.includes('error={fieldErrors.code}') &&
        loginSrc.includes("fieldErrors.password") &&
        loginSrc.includes('role="alert"') &&
        loginSrc.includes("aria-invalid=") &&
        loginSrc.includes("aria-describedby={passwordErrorId}") &&
        loginSrc.includes('showPassword ? "Hide password" : "Show password"'),
      "Inline field errors and password toggle aria-label toggle are wired for all fields"
    );

    assert(
      loginSrc.includes("usePrefersReducedMotion()") &&
        loginSrc.includes("staggerList") &&
        loginSrc.includes("triggerErrorShake") &&
        loginSrc.includes("shakeAnimRef.current?.cancel?.()") &&
        panelSrc.includes("usePrefersReducedMotion()") &&
        panelSrc.includes("createMotionPath") &&
        panelSrc.includes("ORBIT_ELLIPSE_PATH") &&
        panelSrc.includes("orbitPathRef") &&
        !panelSrc.includes("PULSE_PATH") &&
        !panelSrc.includes("pulsePathRef") &&
        panelSrc.includes("loop: true") &&
        panelSrc.includes("data-typing-dot") &&
        panelSrc.includes("handle?.cancel?.()"),
      "All anime.js animations respect prefers-reduced-motion, use renamed orbit identifiers, and cancel on unmount"
    );

    assert(
      loginSrc.includes('strategy: "oauth_google"') &&
        loginSrc.includes("/auth/migrate-login") &&
        loginSrc.includes("handleSignInOutcome") &&
        loginSrc.includes("submitClientTrustCode") &&
        loginSrc.includes("resendClientTrustCode") &&
        loginSrc.includes("isExpiredSignInError") &&
        loginSrc.includes('navigate("/")'),
      "All existing authentication flows, migration fallback, client trust OTP, and redirects are preserved"
    );

    assert(
      !/[\u{1F300}-\u{1FAFF}]/u.test(loginSrc) &&
        !/[\u{1F300}-\u{1FAFF}]/u.test(panelSrc),
      "No emoji characters used as icons in LoginPage or AuthImagePanel"
    );
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exitCode = 1;
});
