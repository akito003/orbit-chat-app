/**
 * Automated Verification Suite for Orbit Brand Constant Consistency (Frontend)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { APP_NAME, DEFAULT_USER_DISPLAY_NAME } from "../src/lib/brand.js";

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

console.log("=================================================");
console.log("   ORBIT: FRONTEND BRAND CONSISTENCY SUITE");
console.log("=================================================\n");

assert(APP_NAME === "Orbit", "Frontend APP_NAME constant is 'Orbit'");
assert(
  DEFAULT_USER_DISPLAY_NAME === "Orbit User",
  "Frontend DEFAULT_USER_DISPLAY_NAME constant is 'Orbit User'"
);

const indexHtml = fs.readFileSync(path.join(frontendRoot, "index.html"), "utf8");
assert(
  indexHtml.includes("<title>Orbit — Real-Time Messaging</title>"),
  "index.html title uses 'Orbit'"
);

const screenFiles = [
  "src/App.jsx",
  "src/components/Navbar.jsx",
  "src/components/AuthImagePanel.jsx",
  "src/components/auth/AuthShell.jsx",
  "src/pages/LoginPage.jsx",
  "src/pages/SignUpPage.jsx",
  "src/components/NoChatSelected.jsx",
  "src/components/NewChatModal.jsx",
];
for (const relPath of screenFiles) {
  const src = fs.readFileSync(path.join(frontendRoot, relPath), "utf8");
  assert(
    src.includes("APP_NAME") && src.includes("lib/brand.js"),
    `${relPath} imports and uses APP_NAME from brand.js`
  );
}

for (const relPath of ["src/pages/ProfilePage.jsx", "src/store/useCallStore.js"]) {
  const src = fs.readFileSync(path.join(frontendRoot, relPath), "utf8");
  assert(
    src.includes("DEFAULT_USER_DISPLAY_NAME") && src.includes("lib/brand.js"),
    `${relPath} imports and uses DEFAULT_USER_DISPLAY_NAME from brand.js`
  );
}

// Verify protected internal identifiers were NOT renamed
const chatStoreSrc = fs.readFileSync(
  path.join(frontendRoot, "src/store/useChatStore.js"),
  "utf8"
);
const callMgrSrc = fs.readFileSync(
  path.join(frontendRoot, "src/lib/callManager.js"),
  "utf8"
);
assert(
  chatStoreSrc.includes('"pulse-unread-sync"'),
  "BroadcastChannel name 'pulse-unread-sync' remains unchanged"
);
assert(
  callMgrSrc.includes('"[PulseCall]"'),
  "Debug log prefix '[PulseCall]' remains unchanged"
);

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
