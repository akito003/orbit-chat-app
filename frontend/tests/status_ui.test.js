/**
 * Automated Frontend Verification Suite for Friend Status:
 * - StatusChip rendering (emoji, text, remaining time) and expiry hiding
 * - SetStatusModal validation, presets, durations, utcOffsetMinutes, and ModalDialog reuse
 * - Realtime status:update store sync across authUser, friends, discoverResults, users, selectedUser
 * - DiscoverPage "Your status" row and "Friends' status" empty & filled states (most recent first)
 * - Sidebar [data-status-slot] and ChatHeader status chip rendering
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  STATUS_DURATIONS,
  STATUS_PRESETS,
  formatStatusRemaining,
  getFriendsWithActiveStatus,
  isStatusActive,
  parseStatusInput,
  validateStatusDraft,
} from "../src/lib/status.js";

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
  console.log("   ORBIT: FRIEND STATUS FRONTEND TEST SUITE");
  console.log("=================================================\n");

  const now = Date.now();
  const inTwoHours = new Date(now + 2 * 3600_000 + 60_000).toISOString();
  const inFortyFiveMin = new Date(now + 44 * 60_000 + 30_000).toISOString();
  const expiredAt = new Date(now - 10_000).toISOString();

  // 1. Pure helpers: presets, durations, remaining time, parsing, validation
  console.log("TEST 1: Status helpers, presets, durations & validation");
  {
    assert(
      STATUS_PRESETS.length === 4 &&
        STATUS_PRESETS.some((p) => p.emoji === "⚡" && p.text === "locking in") &&
        STATUS_PRESETS.some((p) => p.emoji === "🎧" && p.text === "bumping tunes") &&
        STATUS_PRESETS.some((p) => p.emoji === "🧪" && p.text === "in the lab") &&
        STATUS_PRESETS.some((p) => p.emoji === "💤" && p.text === "afk"),
      "STATUS_PRESETS defines all 4 required presets"
    );

    assert(
      STATUS_DURATIONS.map((d) => d.id).join(",") === "1h,4h,today,24h",
      "STATUS_DURATIONS defines 1h, 4h, today, and 24h"
    );

    assert(
      formatStatusRemaining(inTwoHours, now) === "2h left" &&
        formatStatusRemaining(inFortyFiveMin, now) === "45m left" &&
        formatStatusRemaining(new Date(now + 15_000).toISOString(), now) === "<1m left" &&
        formatStatusRemaining(expiredAt, now) === null,
      "formatStatusRemaining formats hours, minutes, <1m, and returns null on expiry"
    );

    const parsed = parseStatusInput("🔥 Shipping v2");
    const parsedTextOnly = parseStatusInput("heads down");
    assert(
      parsed.emoji === "🔥" &&
        parsed.text === "Shipping v2" &&
        parsedTextOnly.emoji === "" &&
        parsedTextOnly.text === "heads down",
      "parseStatusInput splits leading emoji cleanly from text"
    );

    const emptyCheck = validateStatusDraft({ emoji: "", text: "   ", duration: "1h" });
    const tooLongCheck = validateStatusDraft({ text: "x".repeat(41), duration: "1h" });
    const multiEmojiCheck = validateStatusDraft({ emoji: "😀😎", text: "", duration: "1h" });
    const todayOk = validateStatusDraft({ emoji: "☕", text: "coffee", duration: "today" });
    const fourHourOk = validateStatusDraft({ emoji: "⚡", text: "focus", duration: "4h" });

    assert(
      !emptyCheck.valid &&
        !tooLongCheck.valid &&
        !multiEmojiCheck.valid &&
        todayOk.valid &&
        typeof todayOk.payload.utcOffsetMinutes === "number" &&
        fourHourOk.valid &&
        !("utcOffsetMinutes" in fourHourOk.payload),
      "validateStatusDraft rejects empty/long/multi-emoji and includes utcOffsetMinutes for 'today'"
    );

    const activeList = getFriendsWithActiveStatus(
      [
        { _id: "f1", fullName: "Older", status: { emoji: "☕", text: "tea", expiresAt: inTwoHours, updatedAt: new Date(now - 5000).toISOString() } },
        { _id: "f2", fullName: "Expired", status: { emoji: "💤", text: "gone", expiresAt: expiredAt, updatedAt: new Date(now - 1000).toISOString() } },
        { _id: "f3", fullName: "Newest", status: { emoji: "🎧", text: "beats", expiresAt: inTwoHours, updatedAt: new Date(now - 1000).toISOString() } },
      ],
      now
    );
    assert(
      activeList.length === 2 &&
        activeList[0]._id === "f3" &&
        activeList[1]._id === "f1" &&
        !isStatusActive({ emoji: "💤", text: "gone", expiresAt: expiredAt }, now),
      "getFriendsWithActiveStatus excludes expired entries and sorts most recent first"
    );
  }

  // 2. SSR rendering & realtime store updates via Vite
  console.log("\nTEST 2: StatusChip, realtime status:update store sync, Discover/Sidebar/Header rendering");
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
    const { default: StatusChip } = await vite.ssrLoadModule("/src/components/StatusChip.jsx");
    const { default: DiscoverPage } = await vite.ssrLoadModule("/src/pages/DiscoverPage.jsx");
    const { default: Sidebar } = await vite.ssrLoadModule("/src/components/Sidebar.jsx");
    const { default: ChatHeader } = await vite.ssrLoadModule("/src/components/ChatHeader.jsx");

    // StatusChip active vs expired
    const activeChipHtml = renderToStaticMarkup(
      React.createElement(StatusChip, {
        status: { emoji: "⚡", text: "locking in", expiresAt: inTwoHours },
      })
    );
    const expiredChipHtml = renderToStaticMarkup(
      React.createElement(StatusChip, {
        status: { emoji: "💤", text: "old", expiresAt: expiredAt },
      })
    );
    assert(
      activeChipHtml.includes("data-status-chip") &&
        activeChipHtml.includes("⚡") &&
        activeChipHtml.includes("locking in") &&
        activeChipHtml.includes("2h left") &&
        expiredChipHtml === "",
      "StatusChip renders emoji, text, and remaining time when active, and renders nothing when expired"
    );

    // Realtime store update on status:update
    const mockSocket = { id: "s-status" };
    const staleSocket = { id: "s-old" };
    const f1 = { _id: "f1", fullName: "Ada Lovelace", status: null };
    const stranger = { _id: "u9", fullName: "Stranger", relationshipState: "none", status: null };

    useAuthStore.setState({ authUser: { _id: "me", fullName: "Me", status: null }, socket: mockSocket, onlineUsers: ["f1"] });
    useFriendStore.setState({
      friends: [f1],
      incomingRequests: [],
      outgoingRequests: [],
      discoverResults: [{ ...f1, relationshipState: "accepted" }, stranger],
      isLoading: false,
      isDiscoverLoading: false,
      error: null,
      actionLoading: {},
    });
    useChatStore.setState({
      users: [{ _id: "f1", fullName: "Ada Lovelace", status: null, lastMessage: { text: "hey", createdAt: new Date(now).toISOString() } }],
      selectedUser: { _id: "f1", fullName: "Ada Lovelace", status: null },
      unreadCounts: {},
      isUsersLoading: false,
    });

    const liveStatus = {
      emoji: "🧪",
      text: "in the lab",
      expiresAt: inTwoHours,
      updatedAt: new Date(now).toISOString(),
    };

    // Stale socket event is ignored
    useFriendStore.getState().handleStatusUpdate({ userId: "f1", status: liveStatus }, staleSocket);
    assert(
      useFriendStore.getState().friends[0].status === null,
      "Stale socket status:update event is ignored"
    );

    // Current socket updates friend, accepted discover entry, chat users, and selectedUser without touching stranger
    useFriendStore.getState().handleStatusUpdate({ userId: "f1", status: liveStatus }, mockSocket);
    useFriendStore.getState().handleStatusUpdate({ userId: "u9", status: liveStatus }, mockSocket);
    assert(
      useFriendStore.getState().friends[0].status?.emoji === "🧪" &&
        useFriendStore.getState().discoverResults[0].status?.text === "in the lab" &&
        useFriendStore.getState().discoverResults[1].status === null &&
        useChatStore.getState().users[0].status?.emoji === "🧪" &&
        useChatStore.getState().selectedUser?.status?.text === "in the lab",
      "status:update syncs friends, accepted discover entries, DM users, and selectedUser without refetching"
    );

    // Sidebar [data-status-slot] and ChatHeader show friend's active status
    const sidebarHtml = renderToStaticMarkup(React.createElement(Sidebar));
    const headerHtml = renderToStaticMarkup(React.createElement(ChatHeader));
    assert(
      sidebarHtml.includes("data-status-slot") &&
        sidebarHtml.includes("in the lab") &&
        headerHtml.includes("data-status-chip") &&
        headerHtml.includes("in the lab"),
      "Friend status appears in Sidebar [data-status-slot] and ChatHeader next to online status"
    );

    // DiscoverPage filled state
    const discoverFilledHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, { initialEntries: ["/discover"] }, React.createElement(DiscoverPage))
    );
    assert(
      discoverFilledHtml.includes("Your status") &&
        discoverFilledHtml.includes("Friends&#x27; status") &&
        discoverFilledHtml.includes("in the lab") &&
        !discoverFilledHtml.includes("data-friends-status-empty"),
      "DiscoverPage renders 'Your status' row and filled 'Friends' status' section"
    );

    // Clear friend status -> DiscoverPage empty state
    useFriendStore.getState().handleStatusUpdate({ userId: "f1", status: null }, mockSocket);
    const discoverEmptyHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, { initialEntries: ["/discover"] }, React.createElement(DiscoverPage))
    );
    assert(
      discoverEmptyHtml.includes("data-friends-status-empty") &&
        discoverEmptyHtml.includes("No friends have an active status right now."),
      "DiscoverPage renders empty state when no friends have active statuses"
    );

    // Cleanup timers cleanly
    useFriendStore.getState().clearFriendState();
  } finally {
    React.useSyncExternalStore = origUseSyncExternalStore;
    await vite.close();
  }

  // 3. Static checks for SetStatusModal & ProfilePage entry point
  console.log("\nTEST 3: SetStatusModal & ProfilePage wiring");
  {
    const modalSrc = fs.readFileSync(
      path.join(frontendRoot, "src/components/SetStatusModal.jsx"),
      "utf8"
    );
    const profileSrc = fs.readFileSync(
      path.join(frontendRoot, "src/pages/ProfilePage.jsx"),
      "utf8"
    );
    assert(
      modalSrc.includes("<ModalDialog") &&
        modalSrc.includes("STATUS_PRESETS") &&
        modalSrc.includes("STATUS_DURATIONS") &&
        modalSrc.includes("role=\"radiogroup\"") &&
        modalSrc.includes("text-danger") &&
        !/(bg|text|border)-crimson\b/.test(modalSrc) &&
        modalSrc.includes("min-h-[44px]") &&
        profileSrc.includes("<SetStatusModal") &&
        profileSrc.includes("Set status"),
      "SetStatusModal reuses ModalDialog with presets, durations, danger errors, 44px targets, and ProfilePage wires entry point"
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
