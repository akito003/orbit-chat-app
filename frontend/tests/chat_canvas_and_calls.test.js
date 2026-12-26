/**
 * Automated Verification Suite for Orbit Chat Canvas & Call Screens Redesign:
 * - Bubble grouping (first, middle, last, single, date & call breaks) and adaptive corners (22px / 6px)
 * - Unread rift anchor capture, count, and out-of-window skip (without changing seen-receipt behavior)
 * - MessageBubble rendering (glass incoming, deep violet outgoing, failed danger error, media, call)
 * - ChatHeader status text (online, typing…, offline), Eclipse ring, and ghost call buttons
 * - MessageInput floating glass pill dock with safe-area padding and >=44px controls
 * - CallScreen active "LIVE · mm:ss · name" pill with eclipse border and crimson dot
 * - ChatContainer role="log" region + polite announcements only for new incoming messages
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  findUnreadRiftAnchor,
  formatCallTimer,
  formatLiveCallPill,
  getBubbleCornerClasses,
  getBubbleGroupPosition,
  getChatHeaderStatus,
} from "../src/lib/chatBubbles.js";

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
  console.log("   ORBIT: CHAT CANVAS & CALL SCREENS SUITE");
  console.log("=================================================\n");

  // 1. Bubble grouping & adaptive corner classes
  console.log("TEST 1: Bubble grouping (single, first, middle, last) & adaptive corners");
  {
    const msgs = [
      { _id: "1", senderId: "uB", text: "a", createdAt: "2026-12-26T10:00:00.000Z" },
      { _id: "2", senderId: "uB", text: "b", createdAt: "2026-12-26T10:01:00.000Z" },
      { _id: "3", senderId: "uB", text: "c", createdAt: "2026-12-26T10:02:00.000Z" },
      { _id: "4", senderId: "uA", text: "solo", createdAt: "2026-12-26T10:03:00.000Z" },
      { _id: "5", type: "call", call: { mode: "audio", status: "completed", durationSeconds: 12 }, senderId: "uA", createdAt: "2026-12-26T10:04:00.000Z" },
      { _id: "6", senderId: "uA", text: "after call", createdAt: "2026-12-26T10:05:00.000Z" },
      { _id: "7", senderId: "uA", text: "next day", createdAt: "2026-12-27T10:00:00.000Z" },
    ];

    assert(
      getBubbleGroupPosition(msgs, 0) === "first" &&
        getBubbleGroupPosition(msgs, 1) === "middle" &&
        getBubbleGroupPosition(msgs, 2) === "last" &&
        getBubbleGroupPosition(msgs, 3) === "single" &&
        getBubbleGroupPosition(msgs, 4) === "call" &&
        getBubbleGroupPosition(msgs, 5) === "single" &&
        getBubbleGroupPosition(msgs, 6) === "single",
      "getBubbleGroupPosition classifies first, middle, last, single, call, and date boundaries"
    );

    assert(
      getBubbleCornerClasses("single", false).includes("rounded-[22px]") &&
        getBubbleCornerClasses("first", false).includes("rounded-bl-[6px]") &&
        getBubbleCornerClasses("middle", false).includes("rounded-l-[6px]") &&
        getBubbleCornerClasses("last", false).includes("rounded-tl-[6px]") &&
        getBubbleCornerClasses("first", true).includes("rounded-br-[6px]") &&
        getBubbleCornerClasses("middle", true).includes("rounded-r-[6px]") &&
        getBubbleCornerClasses("last", true).includes("rounded-tr-[6px]"),
      "Adaptive corners use 22px outer radii and flatten to 6px on touching cluster sides"
    );
  }

  // 2. Unread rift anchor & count
  console.log("\nTEST 2: Unread rift divider anchor placement & window guard");
  {
    const msgs = [
      { _id: "m1", senderId: "uA", receiverId: "uB", receiptsTracked: true, seenAt: "2026-12-26T09:00:00.000Z" },
      { _id: "m2", senderId: "uB", receiverId: "uA", receiptsTracked: true, seenAt: "2026-12-26T09:01:00.000Z" },
      { _id: "m3", senderId: "uB", receiverId: "uA", receiptsTracked: true, seenAt: null },
      { _id: "m4", senderId: "uA", receiverId: "uB", receiptsTracked: true, seenAt: null },
      { _id: "m5", senderId: "uB", receiverId: "uA", receiptsTracked: true, seenAt: null },
    ];

    const anchor = findUnreadRiftAnchor(msgs, { authUserId: "uA" });
    assert(
      anchor?.messageKey === "m3" && anchor?.count === 2,
      "findUnreadRiftAnchor anchors on first unread incoming tracked message and counts accurately"
    );

    const outOfWindow = findUnreadRiftAnchor(msgs, {
      authUserId: "uA",
      hintUnreadCount: 5,
    });
    assert(
      outOfWindow === null,
      "findUnreadRiftAnchor skips divider when first unread message is outside the loaded window"
    );

    const aiNone = findUnreadRiftAnchor(msgs, { authUserId: "uA", isAi: true });
    assert(
      aiNone === null,
      "findUnreadRiftAnchor returns null for AI chats"
    );

    const legacyIgnored = findUnreadRiftAnchor(
      [{ _id: "leg1", senderId: "uB", receiverId: "uA", seenAt: null }],
      { authUserId: "uA" }
    );
    assert(
      legacyIgnored === null,
      "findUnreadRiftAnchor ignores untracked legacy messages"
    );
  }

  // 3. Header status text & live call pill formatting
  console.log("\nTEST 3: Chat header status text & live call pill formatter");
  {
    assert(
      getChatHeaderStatus({ isAi: false, isFriend: true, isOnline: true, isTyping: false }).text === "online" &&
        getChatHeaderStatus({ isAi: false, isFriend: true, isOnline: true, isTyping: true }).text === "typing…" &&
        getChatHeaderStatus({ isAi: false, isFriend: true, isOnline: false, isTyping: false }).text === "offline" &&
        getChatHeaderStatus({ isAi: true }).text === "active",
      "getChatHeaderStatus returns lowercase online, typing…, offline, and active labels"
    );
    assert(
      formatCallTimer(65) === "01:05" &&
        formatLiveCallPill(125, "Ada Lovelace") === "LIVE · 02:05 · Ada Lovelace",
      "formatLiveCallPill outputs 'LIVE · mm:ss · name'"
    );
  }

  // 4. SSR checks for MessageBubble, ChatHeader, MessageInput, CallScreen, IncomingCallModal
  console.log("\nTEST 4: SSR checks for bubbles, header, composer dock, and live call pill");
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
    const { CALL_STATES, useCallStore } = await vite.ssrLoadModule("/src/store/useCallStore.js");
    const { default: MessageBubble } = await vite.ssrLoadModule("/src/components/MessageBubble.jsx");
    const { default: ChatHeader } = await vite.ssrLoadModule("/src/components/ChatHeader.jsx");
    const { default: MessageInput } = await vite.ssrLoadModule("/src/components/MessageInput.jsx");
    const { default: CallScreen } = await vite.ssrLoadModule("/src/components/CallScreen.jsx");
    const { default: IncomingCallModal } = await vite.ssrLoadModule("/src/components/IncomingCallModal.jsx");

    const peer = { _id: "65000000000000000000000b", fullName: "Ada Lovelace", isAi: false };
    useAuthStore.setState({ authUser: { _id: "65000000000000000000000a" }, onlineUsers: [peer._id] });
    useFriendStore.setState({ friends: [peer], incomingRequests: [], outgoingRequests: [], actionLoading: {} });
    useChatStore.setState({ selectedUser: peer, typingUsers: {} });

    const incomingHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: { _id: "690000000000000000000001", senderId: peer._id, text: "Hi", createdAt: "2026-12-26T10:00:00.000Z" },
        isOwn: false,
        selectedUser: peer,
        groupPosition: "middle",
      })
    );
    const outgoingHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: { _id: "690000000000000000000002", senderId: "65000000000000000000000a", text: "Hey", createdAt: "2026-12-26T10:01:00.000Z", receiptsTracked: true },
        isOwn: true,
        selectedUser: peer,
        groupPosition: "last",
      })
    );
    const failedHtml = renderToStaticMarkup(
      React.createElement(MessageBubble, {
        message: { _id: "temp-fail", text: "Unsent", failed: true, error: "Network error", createdAt: "2026-12-26T10:02:00.000Z" },
        isOwn: true,
        selectedUser: peer,
        groupPosition: "single",
      })
    );

    assert(
      incomingHtml.includes("bubble-glass") &&
        incomingHtml.includes("rounded-l-[6px]") &&
        outgoingHtml.includes("bg-outgoing") &&
        outgoingHtml.includes("border-violet/45") &&
        outgoingHtml.includes("rounded-tr-[6px]") &&
        outgoingHtml.includes("font-mono") &&
        failedHtml.includes("data-message-error") &&
        failedHtml.includes("text-danger") &&
        !failedHtml.includes("crimson") &&
        failedHtml.includes("Network error"),
      "MessageBubble renders glass incoming, deep violet outgoing, adaptive corners, mono meta, and danger error with icon + text"
    );

    // ChatHeader online vs typing
    const headerOnlineHtml = renderToStaticMarkup(React.createElement(ChatHeader));
    useChatStore.setState({ selectedUser: peer, typingUsers: { [peer._id]: true } });
    const headerTypingHtml = renderToStaticMarkup(React.createElement(ChatHeader));
    assert(
      headerOnlineHtml.includes("orbit-ring-online") &&
        headerOnlineHtml.includes("font-display") &&
        headerOnlineHtml.includes(">online<") &&
        headerOnlineHtml.includes('aria-label="Voice call"') &&
        headerOnlineHtml.includes('aria-label="Video call"') &&
        headerTypingHtml.includes(">typing…<"),
      "ChatHeader renders Eclipse ring, display name, mono online/typing… status, and accessible ghost call buttons"
    );

    // MessageInput floating glass pill dock
    const dockHtml = renderToStaticMarkup(React.createElement(MessageInput));
    assert(
      dockHtml.includes("data-composer-dock") &&
        dockHtml.includes("env(safe-area-inset-bottom)") &&
        dockHtml.includes("glass") &&
        dockHtml.includes("rounded-full") &&
        dockHtml.includes('aria-label="Attach image or video"') &&
        dockHtml.includes('aria-label="Send message"') &&
        dockHtml.includes("bg-violet-button") &&
        dockHtml.includes("min-h-[44px]"),
      "MessageInput renders floating glass pill dock with safe-area padding, attach button, and >=44px violet send button"
    );

    // Active CallScreen live pill
    useCallStore.setState({
      status: CALL_STATES.ACTIVE,
      mode: "audio",
      peer,
      durationSeconds: 83,
      isMuted: false,
      audioPlaybackBlocked: false,
    });
    const activeCallHtml = renderToStaticMarkup(React.createElement(CallScreen));
    assert(
      activeCallHtml.includes("data-live-call-pill") &&
        activeCallHtml.includes("eclipse-pill-border") &&
        activeCallHtml.includes("bg-crimson") &&
        activeCallHtml.includes("LIVE · 01:23 · Ada Lovelace") &&
        activeCallHtml.includes("min-w-[44px] min-h-[44px]"),
      "CallScreen renders 'LIVE · mm:ss · name' pill with eclipse gradient border, crimson dot, and >=44px controls"
    );

    // IncomingCallModal Eclipse styling
    useCallStore.setState({
      status: CALL_STATES.INCOMING_RINGING,
      mode: "video",
      peer,
    });
    const incomingCallHtml = renderToStaticMarkup(React.createElement(IncomingCallModal));
    assert(
      incomingCallHtml.includes("orbit-ring-online") &&
        incomingCallHtml.includes("font-display") &&
        incomingCallHtml.includes("bg-danger") &&
        incomingCallHtml.includes("Answer with camera off"),
      "IncomingCallModal renders Eclipse styling with online ring, danger decline, and camera-off answer button"
    );
  } finally {
    React.useSyncExternalStore = origUseSyncExternalStore;
    await vite.close();
  }

  // 5. Static checks: log region, rift divider CSS, seen-receipt preservation
  console.log("\nTEST 5: Accessibility log region, rift divider & seen-receipt preservation");
  {
    const containerSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/ChatContainer.jsx"),
      "utf8"
    );
    const indexCss = fs.readFileSync(path.join(frontendRoot, "src/index.css"), "utf8");

    assert(
      containerSrc.includes('role="log"') &&
        containerSrc.includes('aria-live="off"') &&
        containerSrc.includes('role="status" aria-live="polite"') &&
        containerSrc.includes("RIFT · {count} NEW") &&
        containerSrc.includes("coordinateInitialPositionAndVisibility") &&
        containerSrc.includes("createSeenVisibilityController") &&
        containerSrc.includes("SCROLL_STICKY_THRESHOLD_PX") &&
        containerSrc.includes("data-new-messages-chip"),
      "ChatContainer uses role='log' with polite incoming-only announcements, RIFT divider, and preserves seen-receipt & scroll rules"
    );

    assert(
      indexCss.includes(".bubble-glass") &&
        indexCss.includes(".rift-line") &&
        indexCss.includes(".eclipse-pill-border"),
      "index.css defines bubble-glass, rift-line, and eclipse-pill-border utilities"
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
