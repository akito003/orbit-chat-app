/**
 * Automated Verification Suite for Pre-Viva Fixes:
 * - Clerk reset_password_email_code helpers (send, legacy error, verify, setActive, resend, 2FA delegation)
 * - LoginPage SSR renders 'Forgot password?' trigger and accessible reset flow markup
 * - MessageInput key handling (desktop Enter/Shift+Enter, touch Enter, IME composition guard)
 * - MessageInput auto-growing textarea capped at 5 lines
 * - MessageInput SSR renders <textarea rows={1} maxLength={4000}> and MessageBubble keeps whitespace-pre-wrap
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  LEGACY_NOT_MIGRATED_RESET_MESSAGE,
  completePasswordReset,
  isLegacyNotMigratedError,
  requestPasswordResetCode,
  resendPasswordResetCode,
} from "../src/lib/clerkLoginFlow.js";
import {
  COMPOSER_LINE_HEIGHT_PX,
  COMPOSER_PADDING_Y_PX,
  MAX_COMPOSER_LINES,
  computeComposerHeight,
  isImeComposing,
  isTouchPrimaryDevice,
  shouldSendOnKeyDown,
} from "../src/lib/messageInput.js";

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
  console.log("   ORBIT: PRE-VIVA FIXES FRONTEND SUITE");
  console.log("=================================================\n");

  // 1. Forgot password Clerk flow helpers
  console.log("TEST 1: Clerk reset_password_email_code helpers");
  {
    const emptyEmail = await requestPasswordResetCode({ email: "   ", signIn: {} });
    assert(
      emptyEmail.status === "validation_error",
      "requestPasswordResetCode validates empty email"
    );

    let capturedCreate = null;
    const sent = await requestPasswordResetCode({
      email: "  Ada@Example.COM ",
      signIn: {
        create: async (params) => {
          capturedCreate = params;
          return { status: "needs_first_factor" };
        },
      },
    });
    assert(
      sent.status === "code_sent" &&
        sent.email === "ada@example.com" &&
        capturedCreate?.strategy === "reset_password_email_code" &&
        capturedCreate?.identifier === "ada@example.com",
      "requestPasswordResetCode normalizes email and invokes reset_password_email_code"
    );

    const legacyRes = await requestPasswordResetCode({
      email: "old@example.com",
      signIn: {
        create: async () => {
          const err = new Error("Not found");
          err.errors = [{ code: "form_identifier_not_found" }];
          throw err;
        },
      },
    });
    assert(
      legacyRes.status === "legacy_account" &&
        legacyRes.message === LEGACY_NOT_MIGRATED_RESET_MESSAGE &&
        legacyRes.message ===
          "We couldn't reset a password for this email. Check the spelling. If you signed up with Google, use Continue with Google. If you have an older account, sign in once with your old password." &&
        isLegacyNotMigratedError({ errors: [{ code: "strategy_for_user_invalid" }] }),
      "Neutral reset error covers typo, Google sign-up, and older unmigrated accounts"
    );

    let resendStrategy = null;
    await resendPasswordResetCode({
      signIn: {
        prepareFirstFactor: async (p) => {
          resendStrategy = p.strategy;
        },
      },
    });
    assert(
      resendStrategy === "reset_password_email_code",
      "resendPasswordResetCode calls prepareFirstFactor with reset_password_email_code"
    );

    const emptyCode = await completePasswordReset({
      code: "",
      password: "Password123!",
      signIn: {},
      setActive: async () => {},
    });
    const emptyPw = await completePasswordReset({
      code: "123456",
      password: "",
      signIn: {},
      setActive: async () => {},
    });
    assert(
      emptyCode.status === "validation_error" &&
        emptyCode.field === "code" &&
        emptyPw.status === "validation_error" &&
        emptyPw.field === "password",
      "completePasswordReset validates empty code and password"
    );

    let attemptParams = null;
    let activatedSession = null;
    const completed = await completePasswordReset({
      code: " 654321 ",
      password: "NewSecurePassword1!",
      signIn: {
        attemptFirstFactor: async (params) => {
          attemptParams = params;
          return { status: "complete", createdSessionId: "sess_reset_1" };
        },
      },
      setActive: async ({ session }) => {
        activatedSession = session;
      },
    });
    assert(
      completed.status === "complete" &&
        attemptParams?.strategy === "reset_password_email_code" &&
        attemptParams?.code === "654321" &&
        attemptParams?.password === "NewSecurePassword1!" &&
        activatedSession === "sess_reset_1",
      "completePasswordReset verifies code+password and activates returned session"
    );

    let prepared2fa = false;
    const needs2fa = await completePasswordReset({
      code: "111222",
      password: "NewSecurePassword1!",
      signIn: {
        attemptFirstFactor: async () => ({
          status: "needs_second_factor",
          supportedSecondFactors: [{ strategy: "email_code", emailAddressId: "em_1" }],
        }),
        prepareSecondFactor: async () => {
          prepared2fa = true;
        },
      },
      setActive: async () => {},
      fallbackEmail: "ada@example.com",
    });
    assert(
      needs2fa.status === "needs_email_verification" && prepared2fa,
      "completePasswordReset delegates second-factor requirement cleanly"
    );
  }

  // 2. Message input key handling & auto-grow height math
  console.log("\nTEST 2: MessageInput key rules & auto-grow height");
  {
    assert(
      shouldSendOnKeyDown({ key: "Enter", shiftKey: false }, { isTouch: false }) === true,
      "Desktop Enter sends message"
    );
    assert(
      shouldSendOnKeyDown({ key: "Enter", shiftKey: true }, { isTouch: false }) === false,
      "Desktop Shift+Enter inserts newline"
    );
    assert(
      shouldSendOnKeyDown({ key: "Enter", shiftKey: false }, { isTouch: true }) === false,
      "Touch device Enter inserts newline instead of sending"
    );
    assert(
      shouldSendOnKeyDown(
        { key: "Enter", shiftKey: false, isComposing: true },
        { isTouch: false }
      ) === false &&
        shouldSendOnKeyDown(
          { key: "Enter", shiftKey: false, nativeEvent: { isComposing: true } },
          { isTouch: false }
        ) === false &&
        shouldSendOnKeyDown(
          { key: "Enter", shiftKey: false, keyCode: 229 },
          { isTouch: false }
        ) === false &&
        isImeComposing({ keyCode: 229 }) === true,
      "Never sends while an IME is composing"
    );
    assert(
      isTouchPrimaryDevice(() => ({ matches: true })) === true &&
        isTouchPrimaryDevice(() => ({ matches: false })) === false,
      "isTouchPrimaryDevice respects (pointer: coarse) media query"
    );

    const maxHeight = MAX_COMPOSER_LINES * COMPOSER_LINE_HEIGHT_PX + COMPOSER_PADDING_Y_PX;
    const single = computeComposerHeight(32);
    const threeLines = computeComposerHeight(80);
    const overflowing = computeComposerHeight(260);
    assert(
      single.heightPx === COMPOSER_LINE_HEIGHT_PX + COMPOSER_PADDING_Y_PX &&
        !single.isScrollable &&
        threeLines.heightPx === 80 &&
        !threeLines.isScrollable &&
        overflowing.heightPx === maxHeight &&
        overflowing.isScrollable === true,
      "computeComposerHeight grows up to 5 lines then caps and enables scrolling"
    );
  }

  // 3. SSR checks for LoginPage, MessageInput & MessageBubble
  console.log("\nTEST 3: SSR checks for LoginPage, MessageInput & MessageBubble");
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

  const origUseSyncExternalStore = React.useSyncExternalStore;
  React.useSyncExternalStore = (subscribe, getSnapshot) =>
    origUseSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  try {
    const { default: LoginPage } = await vite.ssrLoadModule("/src/pages/LoginPage.jsx");
    const { default: MessageInput } = await vite.ssrLoadModule("/src/components/MessageInput.jsx");
    const { default: MessageBubble } = await vite.ssrLoadModule("/src/components/MessageBubble.jsx");
    const { useChatStore } = await vite.ssrLoadModule("/src/store/useChatStore.js");
    const { useFriendStore } = await vite.ssrLoadModule("/src/store/useFriendStore.js");

    const loginHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/login"] },
        React.createElement(LoginPage)
      )
    );
    assert(
      loginHtml.includes("Forgot password?"),
      "LoginPage renders 'Forgot password?' button"
    );

    useFriendStore.setState({
      friends: [{ _id: "f1", fullName: "Riya" }],
      incomingRequests: [],
      outgoingRequests: [],
      actionLoading: {},
    });
    useChatStore.setState({ selectedUser: { _id: "f1", fullName: "Riya" } });

    const inputHtml = renderToStaticMarkup(React.createElement(MessageInput));
    assert(
      inputHtml.includes("<textarea") &&
        inputHtml.includes('rows="1"') &&
        inputHtml.includes('maxLength="4000"') &&
        !inputHtml.includes('type="text"'),
      "MessageInput renders auto-growing <textarea rows=1 maxLength=4000>"
    );

    const bubbleHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: {
          _id: "m1",
          text: "Line 1\nLine 2",
          createdAt: "2026-12-27T10:00:00.000Z",
        },
        isOwn: true,
        selectedUser: { _id: "f1", fullName: "Riya" },
      })
    );
    assert(
      bubbleHtml.includes("whitespace-pre-wrap") && bubbleHtml.includes("Line 1\nLine 2"),
      "MessageBubble preserves line breaks with whitespace-pre-wrap"
    );
  } finally {
    React.useSyncExternalStore = origUseSyncExternalStore;
    await vite.close();
  }

  // 4. Static wiring check for LoginPage reset steps & no crimson errors
  console.log("\nTEST 4: LoginPage reset flow wiring");
  {
    const loginSrc = fs.readFileSync(
      path.join(frontendRoot, "src/pages/LoginPage.jsx"),
      "utf8"
    );
    assert(
      loginSrc.includes("requestPasswordResetCode") &&
        loginSrc.includes("completePasswordReset") &&
        loginSrc.includes("resendPasswordResetCode") &&
        loginSrc.includes('id="reset-email"') &&
        loginSrc.includes('id="reset-code"') &&
        loginSrc.includes('id="reset-password"') &&
        loginSrc.includes('autoComplete="new-password"') &&
        !/(bg|text|border)-crimson\b/.test(loginSrc),
      "LoginPage wires full reset_password_email_code flow with accessible inputs and Eclipse danger errors"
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
