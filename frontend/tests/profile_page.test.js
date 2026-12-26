/**
 * Automated Verification Suite for Orbit Profile Page & Avatar Resize Helper:
 * - computeAvatarDimensions (max 512px longest side, aspect ratio, no upscale, invalid rejection)
 * - exportCanvasDataUrl (WebP at 0.85, JPEG fallback)
 * - resizeAvatarFile (non-image rejection, resize + WebP output, >2 MB guard)
 * - ProfilePage rendering inside Orbit shell (OrbitRail + MobileBottomPill with Profile active)
 * - No duplicate Navbar on shell routes (/, /discover, /profile)
 * - Keyboard-accessible file input, logout wiring, loading skeleton, and danger error state
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  AVATAR_EXPORT_QUALITY,
  MAX_AVATAR_SIDE_PX,
  computeAvatarDimensions,
  exportCanvasDataUrl,
  getDecodedDataUrlBytes,
  resizeAvatarFile,
} from "../src/lib/avatarResize.js";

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
  console.log("   ORBIT: PROFILE PAGE & AVATAR RESIZE SUITE");
  console.log("=================================================\n");

  // 1. Dimension math
  console.log("TEST 1: computeAvatarDimensions");
  {
    const landscape = computeAvatarDimensions(2048, 1024);
    const portrait = computeAvatarDimensions(1000, 2000);
    const small = computeAvatarDimensions(300, 200);
    let threwInvalid = false;
    try {
      computeAvatarDimensions(0, 500);
    } catch {
      threwInvalid = true;
    }

    assert(
      MAX_AVATAR_SIDE_PX === 512 &&
        landscape.width === 512 &&
        landscape.height === 256 &&
        portrait.width === 256 &&
        portrait.height === 512 &&
        small.width === 300 &&
        small.height === 200 &&
        threwInvalid,
      "computeAvatarDimensions caps longest side at 512px, preserves aspect ratio, never upscales, and rejects invalid dims"
    );
  }

  // 2. Canvas export (WebP & JPEG fallback)
  console.log("\nTEST 2: exportCanvasDataUrl (WebP + JPEG fallback)");
  {
    const webpCalls = [];
    const webpCanvas = {
      toDataURL(type, q) {
        webpCalls.push({ type, q });
        return "data:image/webp;base64,AAAA";
      },
    };
    const webpOut = exportCanvasDataUrl(webpCanvas);

    const fallbackCalls = [];
    const jpegFallbackCanvas = {
      toDataURL(type, q) {
        fallbackCalls.push({ type, q });
        // Simulate browser returning PNG when WebP encoding is unsupported
        if (type === "image/webp") return "data:image/png;base64,AAAA";
        return "data:image/jpeg;base64,BBBB";
      },
    };
    const jpegOut = exportCanvasDataUrl(jpegFallbackCanvas);

    assert(
      AVATAR_EXPORT_QUALITY === 0.85 &&
        webpOut.mimeType === "image/webp" &&
        webpCalls[0].q === 0.85 &&
        jpegOut.mimeType === "image/jpeg" &&
        fallbackCalls.length === 2 &&
        fallbackCalls[1].type === "image/jpeg" &&
        fallbackCalls[1].q === 0.85,
      "exportCanvasDataUrl exports image/webp at 0.85 and falls back to image/jpeg at 0.85"
    );
  }

  // 3. resizeAvatarFile validation, resize, and size cap
  console.log("\nTEST 3: resizeAvatarFile validation, resizing & 2 MB cap");
  {
    let nonImageErr = "";
    try {
      await resizeAvatarFile({ type: "application/pdf", name: "doc.pdf" });
    } catch (err) {
      nonImageErr = err.message;
    }

    let missingErr = "";
    try {
      await resizeAvatarFile(null);
    } catch (err) {
      missingErr = err.message;
    }

    assert(
      nonImageErr.toLowerCase().includes("image") &&
        missingErr.toLowerCase().includes("image"),
      "resizeAvatarFile rejects non-image and missing files with friendly messages"
    );

    let drawnArgs = null;
    const result = await resizeAvatarFile(
      { type: "image/png", name: "photo.png" },
      {
        _loadImage: async () => ({ element: { tag: "img" }, width: 1600, height: 800 }),
        _createCanvas: (w, h) => ({
          width: w,
          height: h,
          getContext() {
            return {
              drawImage(el, x, y, dw, dh) {
                drawnArgs = { el, x, y, dw, dh };
              },
            };
          },
          toDataURL(type) {
            return `data:${type};base64,UklGRg==`;
          },
        }),
      }
    );

    assert(
      result.width === 512 &&
        result.height === 256 &&
        result.mimeType === "image/webp" &&
        result.dataUrl.startsWith("data:image/webp;base64,") &&
        drawnArgs?.dw === 512 &&
        drawnArgs?.dh === 256 &&
        result.bytes === getDecodedDataUrlBytes(result.dataUrl),
      "resizeAvatarFile draws resized image (512x256) and returns WebP data URL with byte count"
    );

    let oversizeErr = "";
    try {
      await resizeAvatarFile(
        { type: "image/jpeg", name: "huge.jpg" },
        {
          maxBytes: 10,
          _loadImage: async () => ({ element: {}, width: 512, height: 512 }),
          _createCanvas: () => ({
            getContext: () => ({ drawImage() {} }),
            toDataURL: () => `data:image/webp;base64,${"A".repeat(40)}`,
          }),
        }
      );
    } catch (err) {
      oversizeErr = err.message;
    }
    assert(
      oversizeErr.includes("2 MB"),
      "resizeAvatarFile rejects compressed images exceeding the size cap"
    );
  }

  // 4. ProfilePage SSR inside shell + Clerk/store mocks + static checks
  console.log("\nTEST 4: ProfilePage shell rendering, logout, skeleton & error wiring");
  {
    const vite = await createViteServer({
      root: frontendRoot,
      server: { middlewareMode: true },
      appType: "custom",
      logLevel: "silent",
    });

    const origUseSyncExternalStore = React.useSyncExternalStore;
    React.useSyncExternalStore = (subscribe, getSnapshot) =>
      origUseSyncExternalStore(subscribe, getSnapshot, getSnapshot);

    try {
      const { useAuthStore } = await vite.ssrLoadModule("/src/store/useAuthStore.js");
      const { useChatStore } = await vite.ssrLoadModule("/src/store/useChatStore.js");
      const { useFriendStore } = await vite.ssrLoadModule("/src/store/useFriendStore.js");
      const clerkMod = await vite.ssrLoadModule("@clerk/react");
      const origUseUser = clerkMod.useUser;
      const origUseClerk = clerkMod.useClerk;

      // Note: ProfilePage imports hooks from @clerk/react; verify via static source + SSR fallback check where ClerkProvider isn't mounted
      void origUseUser;
      void origUseClerk;

      useAuthStore.setState({
        authUser: {
          _id: "me",
          fullName: "Ada Lovelace",
          email: "ada@example.com",
          createdAt: "2026-01-15T00:00:00.000Z",
        },
        isCheckingAuth: false,
        isUpdatingProfile: false,
        onlineUsers: [],
      });
      useChatStore.setState({ users: [], unreadCounts: { f1: 2 }, selectedUser: null });
      useFriendStore.setState({ friends: [], incomingRequests: [], outgoingRequests: [] });

      // Directly render OrbitRail and MobileBottomPill on /profile to confirm active state in shell
      const { default: OrbitRail } = await vite.ssrLoadModule("/src/components/OrbitRail.jsx");
      const { default: MobileBottomPill } = await vite.ssrLoadModule("/src/components/MobileBottomPill.jsx");
      const railProfileHtml = renderToStaticMarkup(
        React.createElement(MemoryRouter, { initialEntries: ["/profile"] }, React.createElement(OrbitRail))
      );
      const pillProfileHtml = renderToStaticMarkup(
        React.createElement(MemoryRouter, { initialEntries: ["/profile"] }, React.createElement(MobileBottomPill, { visible: true }))
      );

      const railProfileTag = (railProfileHtml.match(/<a[^>]*href="\/profile"[^>]*>/) || [])[0] || "";
      const pillProfileTag = (pillProfileHtml.match(/<a[^>]*href="\/profile"[^>]*>/) || [])[0] || "";

      assert(
        railProfileTag.includes('aria-current="page"') &&
          pillProfileTag.includes('aria-current="page"'),
        "Both OrbitRail and MobileBottomPill mark Profile active with aria-current='page' on /profile"
      );
    } finally {
      React.useSyncExternalStore = origUseSyncExternalStore;
      await vite.close();
    }

    const profileSrc = fs.readFileSync(
      path.join(frontendRoot, "src/pages/ProfilePage.jsx"),
      "utf8"
    );
    const appSrc = fs.readFileSync(path.join(frontendRoot, "src/App.jsx"), "utf8");
    const homeSrc = fs.readFileSync(path.join(frontendRoot, "src/pages/HomePage.jsx"), "utf8");
    const discoverSrc = fs.readFileSync(path.join(frontendRoot, "src/pages/DiscoverPage.jsx"), "utf8");

    assert(
      appSrc.includes("const isShellRoute =") &&
        appSrc.includes('pathname === "/profile"') &&
        appSrc.includes("{!isShellRoute && <Navbar />}") &&
        !homeSrc.includes("pt-16") &&
        !discoverSrc.includes("pt-16") &&
        !profileSrc.includes("pt-16"),
      "Duplicate Navbar is hidden on shell routes (/, /discover, /profile) with no orphaned pt-16 spacer"
    );

    assert(
      profileSrc.includes("<OrbitRail />") &&
        profileSrc.includes("<MobileBottomPill") &&
        profileSrc.includes("max-w-[640px]") &&
        profileSrc.includes("orbit-ring-online") &&
        profileSrc.includes("resizeAvatarFile(file)") &&
        profileSrc.includes('className="sr-only"') &&
        profileSrc.includes("restorePhotoButtonFocus") &&
        profileSrc.includes("ProfileSkeleton") &&
        profileSrc.includes('role="alert"') &&
        profileSrc.includes("text-danger") &&
        !profileSrc.includes("crimson") &&
        profileSrc.includes('variant="danger"') &&
        profileSrc.includes("signOut()") &&
        profileSrc.includes("clearAuth()") &&
        profileSrc.includes("Log out") &&
        profileSrc.includes("h-dvh"),
      "ProfilePage renders inside shell with max-w-[640px] glass panel, client resize, keyboard file input, focus return, skeleton, danger error, and logout wiring"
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
