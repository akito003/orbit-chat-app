/**
 * Automated Verification Suite for Frontend Security & Deployment Hardening:
 * - Shared VITE_API_BASE_URL / relative "/api" production & localhost dev fallback config
 * - Friendly 429 rate-limit toast handler & Axios interceptor wiring
 * - MessageInput maxLength & MessageBubble noopener,noreferrer links
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  MAX_MESSAGE_TEXT_LENGTH,
  resolveApiConfig,
  API_BASE_URL,
  SOCKET_URL,
} from "../src/lib/config.js";
import { axiosInstance, handleRateLimitResponse } from "../src/lib/axios.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
  console.log("   PULSE: FRONTEND SECURITY & DEPLOY CONFIG");
  console.log("=================================================");

  // 1. Shared API / Socket URL resolution & Vite proxy
  {
    const devUnset = resolveApiConfig({ DEV: true, MODE: "development" });
    assert(
      devUnset.apiBaseUrl === "/api" && devUnset.socketUrl === undefined,
      "1. Unset VITE_API_BASE_URL in dev uses same-origin '/api' and no hard-coded Socket.IO URL"
    );

    const prodUnset = resolveApiConfig({ DEV: false, MODE: "production" });
    assert(
      prodUnset.apiBaseUrl === "/api" && prodUnset.socketUrl === undefined,
      "1. Unset VITE_API_BASE_URL in production uses same-origin '/api' and no hard-coded Socket.IO URL"
    );

    const explicitOrigin = resolveApiConfig({
      DEV: false,
      MODE: "production",
      VITE_API_BASE_URL: "https://api.pulse-chat.example.com/",
    });
    assert(
      explicitOrigin.apiBaseUrl === "https://api.pulse-chat.example.com/api" &&
        explicitOrigin.socketUrl === "https://api.pulse-chat.example.com",
      "1. Explicit VITE_API_BASE_URL configures both Axios and Socket.IO URLs consistently"
    );

    const authStoreSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/store/useAuthStore.js"),
      "utf8"
    );
    const viteConfigSrc = fs.readFileSync(
      path.resolve(__dirname, "../vite.config.js"),
      "utf8"
    );
    assert(
      axiosInstance.defaults.baseURL === API_BASE_URL &&
        authStoreSrc.includes("SOCKET_URL") &&
        SOCKET_URL === undefined &&
        viteConfigSrc.includes("'/api'") &&
        viteConfigSrc.includes("'/socket.io'") &&
        viteConfigSrc.includes("ws: true"),
      "1. axios.js and useAuthStore.js share config and vite.config.js proxies /api and /socket.io"
    );
  }

  // 2. Friendly toast on HTTP 429
  {
    const toasts = [];
    const notify = (msg, opts) => toasts.push({ msg, opts });

    const non429 = handleRateLimitResponse(
      { response: { status: 500, data: { message: "Server error" } } },
      notify
    );
    assert(
      non429 === false && toasts.length === 0,
      "2. Non-429 responses do not trigger rate-limit toast"
    );

    const handledWithMsg = handleRateLimitResponse(
      { response: { status: 429, data: { message: "Too many AI requests." } } },
      notify
    );
    assert(
      handledWithMsg === true &&
        toasts.length === 1 &&
        toasts[0].msg === "Too many AI requests." &&
        toasts[0].opts?.id === "rate-limit-toast",
      "2. 429 response shows server message using deduplicated rate-limit toast ID"
    );

    const handledRetryAfter = handleRateLimitResponse(
      { response: { status: 429, headers: { "retry-after": "15" } } },
      notify
    );
    assert(
      handledRetryAfter === true &&
        toasts.length === 2 &&
        toasts[1].msg.includes("15s"),
      "2. 429 response without JSON body falls back to friendly Retry-After toast"
    );
  }

  // 3. UI input maxLength & window.open noopener,noreferrer
  {
    const inputSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/components/MessageInput.jsx"),
      "utf8"
    );
    assert(
      MAX_MESSAGE_TEXT_LENGTH === 4000 &&
        inputSrc.includes("maxLength={isAi ? 2000 : 4000}"),
      "3. MessageInput enforces maxLength=4000 (and 2000 for Tuesday AI)"
    );

    const bubbleSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/components/MessageBubble.jsx"),
      "utf8"
    );
    assert(
      bubbleSrc.includes('window.open(message.image, "_blank", "noopener,noreferrer")'),
      "3. MessageBubble window.open passes noopener,noreferrer"
    );
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exit(1);
});
