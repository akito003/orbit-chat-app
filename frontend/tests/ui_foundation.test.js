/**
 * Automated Verification Suite for Orbit/Pulse UI Redesign Foundation:
 * - Tailwind v4 @theme tokens, self-hosted @fontsource-variable fonts, no Google Fonts / DaisyUI
 * - motion.js helpers (prefersReducedMotion, reduced-motion jump-to-end-state, cleanup)
 * - Shared primitives in src/components/ui/ (Button, TextField, GlassPanel, Spinner)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  cancelAnimation,
  drawSvgLine,
  fadeAndRise,
  prefersReducedMotion,
  staggerList,
} from "../src/lib/motion.js";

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
  console.log("   PULSE: UI REDESIGN FOUNDATION TEST SUITE");
  console.log("=================================================\n");

  // 1. Design tokens, self-hosted fonts, no Google Fonts / DaisyUI
  console.log("TEST 1: Tokens, fonts, and styling coexistence checks");
  {
    const pkg = JSON.parse(fs.readFileSync(path.join(frontendRoot, "package.json"), "utf8"));
    const indexHtml = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
    const mainJsx = fs.readFileSync(path.join(frontendRoot, "src/main.jsx"), "utf8");
    const indexCss = fs.readFileSync(path.join(frontendRoot, "src/index.css"), "utf8");

    assert(
      !pkg.dependencies?.daisyui && !pkg.devDependencies?.daisyui,
      "DaisyUI is not installed; styling stays pure Tailwind v4"
    );
    const fontsCss = fs.readFileSync(path.join(frontendRoot, "src/styles/fonts.css"), "utf8");
    assert(
      !indexHtml.includes("fonts.googleapis.com") &&
        !indexHtml.includes("fonts.gstatic.com") &&
        mainJsx.includes("./styles/fonts.css") &&
        fontsCss.includes("@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2") &&
        fontsCss.includes("@fontsource-variable/space-grotesk/files/space-grotesk-latin-ext-wght-normal.woff2") &&
        fontsCss.includes("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2") &&
        fontsCss.includes("@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2") &&
        fontsCss.includes("@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2") &&
        fontsCss.includes("@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-ext-wght-normal.woff2") &&
        !fontsCss.includes("cyrillic") &&
        !fontsCss.includes("greek") &&
        !fontsCss.includes("vietnamese"),
      "Self-hosted @fontsource-variable latin/latin-ext subsets imported via fonts.css with no non-Latin subsets or Google Fonts links"
    );
    assert(
      indexCss.includes("@theme") &&
        indexCss.includes("--color-void: #07060b") &&
        indexCss.includes("--color-surface: #100e18") &&
        indexCss.includes("--color-violet: #8b5cf6") &&
        indexCss.includes("--color-violet-button: #7c3aed") &&
        indexCss.includes("--color-crimson: #ff2e54") &&
        indexCss.includes("--color-corona: #ffb020") &&
        indexCss.includes("--color-text: #f3f1f8") &&
        indexCss.includes("--color-muted: #958da8") &&
        indexCss.includes("--color-rim: rgba(255, 255, 255, 0.08)") &&
        indexCss.includes("--color-danger: #ef4444") &&
        indexCss.includes("--eclipse-gradient: linear-gradient(135deg, #ff2e54, #7c3aed, #ffb020)") &&
        !indexCss.includes("--color-acid") &&
        !indexCss.includes("--color-obsidian") &&
        !indexCss.includes("#d4ff00") &&
        indexCss.includes("--font-display:") &&
        indexCss.includes("--font-sans:") &&
        indexCss.includes("--font-mono:") &&
        indexCss.includes("--radius-bubble: 22px") &&
        indexCss.includes("--radius-bubble-tight: 6px") &&
        indexCss.includes("@utility glass") &&
        indexCss.includes("rgba(22, 18, 34, 0.72)") &&
        indexCss.includes("@utility shadow-hard") &&
        indexCss.includes("var(--color-corona)"),
      "index.css defines all Eclipse @theme tokens, glass, corona shadow-hard, and removes old acid/obsidian tokens"
    );
    assert(
      indexCss.includes("--color-success: #34d399") &&
        indexCss.includes("background: var(--color-void)") &&
        indexCss.includes("color: var(--color-text)") &&
        !indexCss.includes("#0f0f0f") &&
        !indexCss.includes("#f0f0f0") &&
        !indexCss.includes("#6366f1") &&
        !indexCss.includes("#4f46e5"),
      "index.css defines --color-success and migrates legacy :root/body colors to Eclipse tokens"
    );
  }

  // 2. motion.js helpers: reduced motion path & cleanup
  console.log("\nTEST 2: motion.js reduced-motion handling & cleanup");
  {
    assert(
      prefersReducedMotion(() => ({ matches: true })) === true &&
        prefersReducedMotion(() => ({ matches: false })) === false &&
        prefersReducedMotion(null) === false,
      "prefersReducedMotion evaluates matchMedia safely"
    );

    const elA = { style: { opacity: "0", transform: "translateY(16px)" } };
    const elB = { style: { opacity: "0", transform: "translateY(12px)" } };
    const svgPath = { style: { strokeDashoffset: "100", opacity: "0" } };
    let animateCalls = 0;

    const fakeAnimate = () => {
      animateCalls += 1;
      return { cancel() {}, revert() {} };
    };

    const rmFade = fadeAndRise(elA, { reducedMotion: true, _animate: fakeAnimate });
    const rmStagger = staggerList([elA, elB], { reducedMotion: true, _animate: fakeAnimate });
    const rmDraw = drawSvgLine(svgPath, { reducedMotion: true, _animate: fakeAnimate });

    assert(
      animateCalls === 0 &&
        elA.style.opacity === "1" &&
        elA.style.transform === "translateY(0px)" &&
        elB.style.opacity === "1" &&
        svgPath.style.strokeDashoffset === "0" &&
        svgPath.style.opacity === "1" &&
        typeof rmFade.cancel === "function" &&
        typeof rmStagger.cancel === "function" &&
        typeof rmDraw.cancel === "function",
      "Reduced motion jumps all helpers to final end state without calling animate()"
    );

    let cancelCount = 0;
    let revertCount = 0;
    let receivedParams = null;
    const spyAnimate = (target, params) => {
      receivedParams = { target, params };
      return {
        cancel() {
          cancelCount += 1;
        },
        revert() {
          revertCount += 1;
        },
      };
    };

    const fadeHandle = fadeAndRise(elA, { reducedMotion: false, _animate: spyAnimate });
    assert(
      receivedParams?.params?.opacity?.[1] === 1 &&
        receivedParams?.params?.translateY?.[1] === 0,
      "fadeAndRise animates compositor-friendly opacity and translateY"
    );
    fadeHandle.cancel();
    fadeHandle.cancel(); // idempotent
    assert(cancelCount === 1, "fadeAndRise cleanup handle cancels animation exactly once");

    let staggerStep = null;
    const listHandle = staggerList([elA, elB], {
      reducedMotion: false,
      step: 60,
      _animate: spyAnimate,
      _stagger: (step) => {
        staggerStep = step;
        return () => step;
      },
    });
    assert(staggerStep === 60, "staggerList forwards stagger step to animejs stagger()");
    listHandle.revert();
    assert(revertCount === 1, "staggerList cleanup handle calls revert()");

    let drawableTarget = null;
    const drawHandle = drawSvgLine(svgPath, {
      reducedMotion: false,
      _animate: spyAnimate,
      _createDrawable: (t) => {
        drawableTarget = t;
        return [{ drawable: true }];
      },
    });
    assert(
      drawableTarget === svgPath &&
        Array.isArray(receivedParams?.target) &&
        receivedParams.target[0]?.drawable === true &&
        receivedParams?.params?.draw?.[1] === "0 1",
      "drawSvgLine wraps target with animejs v5 createDrawable() and animates draw"
    );
    cancelAnimation(drawHandle);
    cancelAnimation(null);
    cancelAnimation({
      cancel() {
        throw new Error("already detached");
      },
    });
    assert(cancelCount === 2, "cancelAnimation cancels handles cleanly and ignores null/errors");
  }

  // 3. UI Primitives (SSR render assertions)
  console.log("\nTEST 3: Shared UI primitives (Button, TextField, GlassPanel, Spinner)");
  {
    const vite = await createViteServer({
      root: frontendRoot,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "silent",
    });

    try {
      const { Button, TextField, GlassPanel, Spinner } = await vite.ssrLoadModule(
        "/src/components/ui/index.js"
      );

      // Button variants + focus ring
      const primaryHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: "primary" }, "Send")
      );
      const ghostHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: "ghost" }, "Cancel")
      );
      const dangerHtml = renderToStaticMarkup(
        React.createElement(Button, { variant: "danger" }, "Delete")
      );
      assert(
        primaryHtml.includes("bg-violet-button") &&
          primaryHtml.includes("text-white") &&
          primaryHtml.includes("shadow-hard") &&
          primaryHtml.includes("focus-visible:outline-2") &&
          primaryHtml.includes("focus-visible:outline-violet") &&
          ghostHtml.includes("bg-transparent") &&
          ghostHtml.includes("border-rim") &&
          dangerHtml.includes("bg-danger") &&
          dangerHtml.includes("text-void"),
        "Button renders primary (violet-button + white + corona hard shadow), ghost, and danger variants with violet focus rings"
      );

      // Button disabled & loading states
      const disabledHtml = renderToStaticMarkup(
        React.createElement(Button, { disabled: true }, "Save")
      );
      const loadingHtml = renderToStaticMarkup(
        React.createElement(Button, { loading: true }, "Sending")
      );
      assert(
        disabledHtml.includes('disabled=""') &&
          loadingHtml.includes('disabled=""') &&
          loadingHtml.includes('aria-busy="true"') &&
          loadingHtml.includes("<progress"),
        "Button disabled and loading states set disabled, aria-busy, and render Spinner"
      );

      // TextField: real <label>, autocomplete, inputMode, hint + error wired via aria-describedby
      const fieldErrorHtml = renderToStaticMarkup(
        React.createElement(TextField, {
          id: "email-field",
          label: "Email address",
          type: "email",
          autoComplete: "email",
          inputMode: "email",
          hint: "Used to sign in",
          error: "Enter a valid email",
          required: true,
        })
      );
      assert(
        fieldErrorHtml.includes('<label for="email-field"') &&
          fieldErrorHtml.includes('id="email-field"') &&
          fieldErrorHtml.includes('autoComplete="email"') &&
          fieldErrorHtml.includes('inputMode="email"') &&
          fieldErrorHtml.includes('aria-invalid="true"') &&
          fieldErrorHtml.includes('aria-describedby="email-field-hint email-field-error"') &&
          fieldErrorHtml.includes('id="email-field-error"') &&
          fieldErrorHtml.includes('role="alert"') &&
          fieldErrorHtml.includes("<svg") &&
          fieldErrorHtml.includes("text-danger") &&
          !fieldErrorHtml.includes("crimson") &&
          fieldErrorHtml.includes("Enter a valid email"),
        "TextField renders real <label>, autoComplete/inputMode, and danger error with icon + aria-describedby + role='alert'"
      );

      const fieldCleanHtml = renderToStaticMarkup(
        React.createElement(TextField, { id: "name-field", label: "Display name" })
      );
      assert(
        fieldCleanHtml.includes('<label for="name-field"') &&
          !fieldCleanHtml.includes("aria-invalid") &&
          !fieldCleanHtml.includes('role="alert"'),
        "TextField omits aria-invalid and error alert when no error is present"
      );

      // GlassPanel
      const panelHtml = renderToStaticMarkup(
        React.createElement(GlassPanel, { as: "section", className: "p-4" }, "Panel body")
      );
      assert(
        panelHtml.startsWith("<section") &&
          panelHtml.includes("glass") &&
          panelHtml.includes("Panel body"),
        "GlassPanel renders .glass utility with configurable element tag"
      );

      // Spinner
      const spinnerHtml = renderToStaticMarkup(
        React.createElement(Spinner, { size: "lg", label: "Loading messages" })
      );
      assert(
        spinnerHtml.startsWith("<progress") &&
          spinnerHtml.includes('aria-label="Loading messages"') &&
          !spinnerHtml.includes("value=") &&
          spinnerHtml.includes("orbit-spinner"),
        "Spinner renders indeterminate native <progress> with aria-label"
      );
    } finally {
      await vite.close();
    }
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
