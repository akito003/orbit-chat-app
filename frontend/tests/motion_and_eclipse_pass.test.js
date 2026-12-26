/**
 * Automated Verification Suite for Orbit Motion Pass & Eclipse Migration:
 * - Scroll ownership (120px bottom threshold + new-messages chip)
 * - Stable message identities & one-time entrance animation (incl. AI clientId continuity)
 * - fadeAndRise delay + start options & pre-hidden first frame
 * - Reduced motion: live media-query subscription, stopped spinner CSS, motion-reduce:animate-none
 * - ModalDialog focus capture & restoration contract
 * - Eclipse tokens migration (--color-success, PasswordStrengthMeter, Toaster, dvh shell, no zinc/indigo)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  SCROLL_STICKY_THRESHOLD_PX,
  collectAnimatedMessageKeys,
  getMessageStableKey,
  isNearBottom,
} from "../src/lib/chatScroll.js";
import { fadeAndRise } from "../src/lib/motion.js";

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

function listSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listSourceFiles(full));
    } else if (/\.(js|jsx|css)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

async function runTests() {
  console.log("=================================================");
  console.log("   ORBIT: MOTION PASS & ECLIPSE MIGRATION SUITE");
  console.log("=================================================\n");

  // 1. Scroll ownership rule (120px threshold)
  console.log("TEST 1: ChatContainer scroll ownership & new-messages chip");
  {
    assert(
      SCROLL_STICKY_THRESHOLD_PX === 120,
      "Sticky bottom threshold is 120px"
    );
    assert(
      isNearBottom({ scrollHeight: 1000, scrollTop: 380, clientHeight: 500 }) === true &&
        isNearBottom({ scrollHeight: 1000, scrollTop: 379, clientHeight: 500 }) === false &&
        isNearBottom({ scrollHeight: 1000, scrollTop: 500, clientHeight: 500 }) === true,
      "isNearBottom returns true at <=120px from bottom and false beyond 120px"
    );

    const chatContainerSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/ChatContainer.jsx"),
      "utf8"
    );
    assert(
      chatContainerSrc.includes("SCROLL_STICKY_THRESHOLD_PX") &&
        chatContainerSrc.includes("data-new-messages-chip") &&
        chatContainerSrc.includes("New messages") &&
        chatContainerSrc.includes("setNewMessagesConvId(convId)") &&
        chatContainerSrc.includes("scrollToBottom"),
      "ChatContainer wires 120px sticky threshold and New messages chip"
    );
  }

  // 2. One-time message animation & stable AI clientId continuity
  console.log("\nTEST 2: One-time message entrance animation & AI clientId");
  {
    const seen = new Set();
    const initial = [
      { _id: "m1", text: "old 1" },
      { _id: "m2", text: "old 2" },
    ];
    const animInit = collectAnimatedMessageKeys(initial, seen, {
      isInitialLoad: true,
    });
    assert(
      animInit.size === 0 && seen.has("m1") && seen.has("m2"),
      "Initial conversation load seeds seen keys and animates zero messages"
    );

    const afterPrepend = [
      { _id: "m0", text: "older" },
      ...initial,
    ];
    const animPrepend = collectAnimatedMessageKeys(afterPrepend, seen, {
      isPrepend: true,
    });
    assert(
      animPrepend.size === 0 && seen.has("m0"),
      "Older history prepend seeds new keys without playing entrance animations"
    );

    const tempAiMsg = { _id: "temp-123", clientId: "ai-client-1", role: "user", content: "Hi" };
    const afterAppend = [...afterPrepend, tempAiMsg];
    const animAppend = collectAnimatedMessageKeys(afterAppend, seen);
    assert(
      animAppend.size === 1 && animAppend.has("ai-client-1"),
      "Newly appended message animates once using its stable clientId"
    );

    const serverReplacedAiMsg = {
      _id: "db-999",
      clientId: "ai-client-1",
      role: "user",
      content: "Hi",
    };
    const afterReplace = [...afterPrepend, serverReplacedAiMsg];
    const animReplace = collectAnimatedMessageKeys(afterReplace, seen);
    assert(
      getMessageStableKey(tempAiMsg) === getMessageStableKey(serverReplacedAiMsg) &&
        animReplace.size === 0,
      "Replacing optimistic AI message with server message keeps key stable and does not replay animation"
    );

    const aiStoreSrc = fs.readFileSync(
      path.join(frontendRoot, "src/store/useAiStore.js"),
      "utf8"
    );
    assert(
      aiStoreSrc.includes("const persistedUserMessage = userMessage") &&
        aiStoreSrc.includes("{ ...userMessage, clientId }"),
      "useAiStore carries clientId onto server-persisted userMessage"
    );
  }

  // 3. fadeAndRise delay + start options & pre-hidden first frame
  console.log("\nTEST 3: fadeAndRise delay, start, and pre-hidden frame");
  {
    const el = { style: { opacity: "", transform: "" } };
    let capturedParams = null;
    let initialOpacityAtAnimateCall = null;

    fadeAndRise(el, {
      distance: 14,
      duration: 300,
      delay: 40,
      start: 60,
      reducedMotion: false,
      _animate: (_target, params) => {
        initialOpacityAtAnimateCall = el.style.opacity;
        capturedParams = params;
        return { cancel() {}, revert() {} };
      },
    });

    assert(
      initialOpacityAtAnimateCall === "0" &&
        el.style.transform === "translateY(14px)" &&
        capturedParams?.delay === 100,
      "fadeAndRise pre-sets hidden first frame synchronously and honors delay + start"
    );
  }

  // 4. Reduced motion: live hook, stopped spinner CSS, motion-reduce:animate-none
  console.log("\nTEST 4: Reduced motion live changes, stopped spinner, and Tailwind loops");
  {
    const indexCss = fs.readFileSync(path.join(frontendRoot, "src/index.css"), "utf8");
    const spinnerBlockStart = indexCss.indexOf("progress.orbit-spinner:indeterminate {");
    const spinnerBlock = indexCss.slice(spinnerBlockStart, indexCss.indexOf("@keyframes orbit-spinner-spin"));
    assert(
      spinnerBlock.includes("@media (prefers-reduced-motion: reduce)") &&
        spinnerBlock.includes("animation: none;") &&
        !spinnerBlock.includes("--_used-spinner-duration: 6s"),
      "Reduced-motion spinner stops rotating (animation: none) instead of slowing to 6s"
    );

    const motionCollapseBlock = indexCss.slice(
      indexCss.indexOf(".motion-collapse {"),
      indexCss.indexOf(".typing-dot {")
    );
    assert(
      !motionCollapseBlock.includes("grid-template-rows") &&
        !motionCollapseBlock.includes("blur("),
      "motion-collapse uses opacity/transform only without grid-template-rows or blur animations"
    );

    const msgEnterBlock = indexCss.slice(
      indexCss.indexOf("@keyframes orbit-message-enter"),
      indexCss.indexOf("@keyframes orbit-fade-in")
    );
    assert(
      msgEnterBlock.includes("opacity:") &&
        msgEnterBlock.includes("translate3d") &&
        !msgEnterBlock.includes("scale("),
      "Message entrance keyframes animate opacity and translate only"
    );

    const srcFiles = listSourceFiles(path.join(frontendRoot, "src"));
    const animateMissingReduce = [];
    for (const file of srcFiles) {
      if (!/\.(jsx|js)$/.test(file)) continue;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\banimate-(spin|pulse|ping|bounce)\b/.test(line) && !line.includes("motion-reduce:animate-none")) {
          animateMissingReduce.push(`${path.relative(frontendRoot, file)}:${idx + 1}`);
        }
      });
    }
    assert(
      animateMissingReduce.length === 0,
      `Every Tailwind animate-* loop includes motion-reduce:animate-none (missing: ${animateMissingReduce.join(", ") || "none"})`
    );

    const useMediaQuerySrc = fs.readFileSync(
      path.join(frontendRoot, "src/lib/useMediaQuery.js"),
      "utf8"
    );
    assert(
      useMediaQuerySrc.includes('addEventListener("change", onStoreChange)') &&
        useMediaQuerySrc.includes("usePrefersReducedMotion"),
      "usePrefersReducedMotion subscribes to live matchMedia change events"
    );
  }

  // 5. Modal focus return & Call exit transitions without remounting media elements
  console.log("\nTEST 5: Modal focus return, call exits, and signup OTP motion");
  {
    const modalSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/ModalDialog.jsx"),
      "utf8"
    );
    assert(
      modalSrc.includes("previousFocusRef.current = document.activeElement") &&
        modalSrc.includes("restorePreviousFocus") &&
        modalSrc.includes("target.focus()"),
      "ModalDialog captures trigger focus before showModal() and restores focus on close"
    );

    const incomingSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/IncomingCallModal.jsx"),
      "utf8"
    );
    const callScreenSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/CallScreen.jsx"),
      "utf8"
    );
    const appSrc = fs.readFileSync(path.join(frontendRoot, "src/App.jsx"), "utf8");
    const signupSrc = fs.readFileSync(
      path.join(frontendRoot, "src/pages/SignUpPage.jsx"),
      "utf8"
    );
    assert(
      incomingSrc.includes('data-call-modal-state={isExiting ? "exiting" : "open"}') &&
        callScreenSrc.includes('data-call-screen-state={isExiting ? "exiting" : "open"}') &&
        appSrc.includes("ref={remoteVideoRef}") &&
        appSrc.includes("ref={remoteAudioRef}"),
      "Call modals animate out via exiting state while App keeps remote audio/video mounted"
    );
    assert(
      signupSrc.includes("staggerItems={false}") &&
        signupSrc.includes("usePrefersReducedMotion"),
      "SignUpPage OTP step avoids double-animating parent and children and respects live reduced motion"
    );
  }

  // 6. Eclipse migration & --color-success token checks
  console.log("\nTEST 6: Eclipse tokens migration, PasswordStrengthMeter, Toaster, and dvh shell");
  {
    const vite = await createViteServer({
      root: frontendRoot,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "silent",
    });

    try {
      const { default: PasswordStrengthMeter } = await vite.ssrLoadModule(
        "/src/components/auth/PasswordStrengthMeter.jsx"
      );
      const strongHtml = renderToStaticMarkup(
        React.createElement(PasswordStrengthMeter, { password: "Orbit!2026Strong" })
      );
      assert(
        strongHtml.includes("bg-success") &&
          strongHtml.includes("text-success") &&
          !strongHtml.includes("emerald-"),
        "PasswordStrengthMeter strong level uses --color-success tokens instead of emerald"
      );
    } finally {
      await vite.close();
    }

    const appSrc = fs.readFileSync(path.join(frontendRoot, "src/App.jsx"), "utf8");
    assert(
      appSrc.includes('background: "var(--color-surface)"') &&
        appSrc.includes('color: "var(--color-text)"') &&
        appSrc.includes('primary: "var(--color-danger)"') &&
        !appSrc.includes("var(--color-crimson)") &&
        appSrc.includes("h-dvh") &&
        appSrc.includes("min-h-dvh") &&
        !appSrc.includes("h-screen"),
      "App.jsx uses Eclipse Toaster tokens (danger for errors, never crimson) and dvh shell units"
    );

    const srcFiles = listSourceFiles(path.join(frontendRoot, "src"));
    const legacyHits = [];
    const legacyPattern = /\b(zinc-|indigo-|h-screen|min-h-screen)|#(6366f1|4f46e5|0f0f0f|f0f0f0|18181b|f4f4f5|27272a)\b/i;
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (legacyPattern.test(content)) {
        legacyHits.push(path.relative(frontendRoot, file));
      }
    }
    assert(
      legacyHits.length === 0,
      `No legacy zinc/indigo/old hex/h-screen classes remain in frontend/src (found: ${legacyHits.join(", ") || "none"})`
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
