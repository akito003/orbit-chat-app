/**
 * Automated Verification Suite for Orbit Brand Constant Consistency (Backend)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { APP_NAME, DEFAULT_USER_DISPLAY_NAME } from "../src/config/brand.js";
import { TUESDAY_SYSTEM_INSTRUCTION } from "../src/prompts/tuesday.prompt.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, "..");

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

console.log("=================================================");
console.log("   ORBIT: BACKEND BRAND CONSISTENCY SUITE");
console.log("=================================================\n");

assert(APP_NAME === "Orbit", "Backend APP_NAME constant is 'Orbit'");
assert(
  DEFAULT_USER_DISPLAY_NAME === "Orbit User",
  "Backend DEFAULT_USER_DISPLAY_NAME constant is 'Orbit User'"
);
assert(
  TUESDAY_SYSTEM_INSTRUCTION.includes("integrated into the Orbit real-time messaging application") &&
    !TUESDAY_SYSTEM_INSTRUCTION.toLowerCase().includes("pulse") &&
    TUESDAY_SYSTEM_INSTRUCTION.includes("witty, sarcastic, intelligent"),
  "Tuesday system prompt names Orbit and preserves personality unchanged"
);

const authSrc = fs.readFileSync(
  path.join(backendRoot, "src/controllers/auth.controller.js"),
  "utf8"
);
const callMgrSrc = fs.readFileSync(
  path.join(backendRoot, "src/lib/callManager.js"),
  "utf8"
);
const clerkUserSrc = fs.readFileSync(
  path.join(backendRoot, "src/lib/clerkUser.js"),
  "utf8"
);
const mediaSrc = fs.readFileSync(
  path.join(backendRoot, "src/controllers/media.controller.js"),
  "utf8"
);

assert(
  authSrc.includes("APP_NAME") && authSrc.includes("config/brand.js"),
  "auth.controller.js uses APP_NAME from config/brand.js"
);
assert(
  callMgrSrc.includes("DEFAULT_USER_DISPLAY_NAME") && callMgrSrc.includes("config/brand.js"),
  "callManager.js uses DEFAULT_USER_DISPLAY_NAME from config/brand.js"
);
assert(
  clerkUserSrc.includes("DEFAULT_USER_DISPLAY_NAME") &&
    clerkUserSrc.includes("@clerk.pulse"),
  "clerkUser.js uses DEFAULT_USER_DISPLAY_NAME and keeps '@clerk.pulse' fallback domain"
);
assert(
  mediaSrc.includes("pulse/messages/"),
  "media.controller.js keeps Cloudinary 'pulse/messages/' folder path unchanged"
);

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
