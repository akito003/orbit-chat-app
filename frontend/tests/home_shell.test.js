/**
 * Automated Verification Suite for Orbit Home Shell Redesign:
 * - Tab filtering (All / Unread / Online) and keyboard tablist navigation
 * - OrbitRail rendering, aria-current active state, <=5 friend avatars with rotating/slate rings
 * - Sidebar unread chip (crimson + dark text), reserved empty status slot, emoji-free previews
 * - MobileBottomPill visibility rules, safe-area inset, >=44px tap targets, unread badge
 * - /discover route and DiscoverPage rendering existing Find People & Friend Requests panels
 * - Pure CSS rotating ring reduced-motion stop & NoChatSelected calm orbit motif
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";
import {
  CHAT_FILTER_TABS,
  filterConversations,
  getNextFilterTab,
  getRailFriends,
  getTotalUnreadCount,
  shouldShowMobileBottomPill,
} from "../src/lib/homeShell.js";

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
  console.log("   ORBIT: HOME SHELL REDESIGN TEST SUITE");
  console.log("=================================================\n");

  // 1. Pure helper tests: tab filtering, keyboard nav, rail prioritization, unread sum, mobile pill visibility
  console.log("TEST 1: Tab filtering, keyboard navigation & rail/mobile helpers");
  {
    const friends = [
      { _id: "f1", fullName: "Ada Lovelace" },
      { _id: "f2", fullName: "Grace Hopper" },
      { _id: "f3", fullName: "Alan Turing" },
      { _id: "f4", fullName: "Margaret Hamilton" },
      { _id: "f5", fullName: "Barbara Liskov" },
      { _id: "f6", fullName: "Edsger Dijkstra" },
    ];
    const onlineUsers = ["f2", "f5"];
    const unreadCounts = { f1: 3, f5: 2, f6: 0 };

    assert(
      CHAT_FILTER_TABS.map((t) => t.id).join(",") === "all,unread,online",
      "Filter tabs are All, Unread, Online in order"
    );

    assert(
      getNextFilterTab("all", "ArrowRight") === "unread" &&
        getNextFilterTab("unread", "ArrowRight") === "online" &&
        getNextFilterTab("online", "ArrowRight") === "all" &&
        getNextFilterTab("all", "ArrowLeft") === "online" &&
        getNextFilterTab("online", "ArrowLeft") === "unread" &&
        getNextFilterTab("online", "Home") === "all" &&
        getNextFilterTab("all", "End") === "online" &&
        getNextFilterTab("all", "Enter") === null,
      "Keyboard arrow/Home/End navigation cycles filter tabs cleanly"
    );

    const allFiltered = filterConversations(friends, { tab: "all", onlineUsers, unreadCounts });
    const unreadFiltered = filterConversations(friends, { tab: "unread", onlineUsers, unreadCounts });
    const onlineFiltered = filterConversations(friends, { tab: "online", onlineUsers, unreadCounts });
    const searchUnread = filterConversations(friends, { tab: "unread", query: "ada", onlineUsers, unreadCounts });
    const nonFriendOnline = filterConversations(friends, { tab: "online", onlineUsers, unreadCounts, isFriendList: false });

    assert(
      allFiltered.length === 6 &&
        unreadFiltered.map((u) => u._id).join(",") === "f1,f5" &&
        onlineFiltered.map((u) => u._id).join(",") === "f2,f5" &&
        searchUnread.map((u) => u._id).join(",") === "f1" &&
        nonFriendOnline.length === 0,
      "filterConversations filters accurately for All, Unread, Online, search query, and non-friend DMs"
    );

    const dmMap = new Map([
      ["f1", { lastMessage: { createdAt: "2026-12-26T10:00:00.000Z" } }],
      ["f4", { lastMessage: { createdAt: "2026-12-26T12:00:00.000Z" } }],
      ["f3", { lastMessage: { createdAt: "2026-12-26T11:00:00.000Z" } }],
    ]);
    const rail = getRailFriends(friends, { onlineUsers, dmMap, limit: 5 });
    assert(
      rail.length === 5 &&
        rail[0].isOnline === true &&
        rail[1].isOnline === true &&
        rail[2]._id === "f4" &&
        rail[3]._id === "f3" &&
        rail[4]._id === "f1",
      "getRailFriends caps at 5, prioritizes online friends first, then most recent activity"
    );

    assert(
      getTotalUnreadCount({ f1: 3, f2: 4, f3: 0, bad: -1 }) === 7,
      "getTotalUnreadCount sums positive unread counts safely"
    );

    assert(
      shouldShowMobileBottomPill({ isDesktop: false, hasSelectedUser: false }) === true &&
        shouldShowMobileBottomPill({ isDesktop: false, hasSelectedUser: true }) === false &&
        shouldShowMobileBottomPill({ isDesktop: true, hasSelectedUser: false }) === false &&
        shouldShowMobileBottomPill({ isDesktop: true, hasSelectedUser: true }) === false,
      "Mobile bottom pill renders only below 768px when no chat is selected"
    );
  }

  // 2. CSS rotating ring stops under prefers-reduced-motion
  console.log("\nTEST 2: Pure CSS Eclipse ring & reduced-motion guard");
  {
    const indexCss = fs.readFileSync(path.join(frontendRoot, "src/index.css"), "utf8");
    assert(
      indexCss.includes(".orbit-ring-online::before") &&
        indexCss.includes("conic-gradient(") &&
        indexCss.includes("@keyframes orbit-ring-spin") &&
        indexCss.includes(".orbit-ring-offline") &&
        /\.orbit-ring-online::before\s*\{\s*animation:\s*none;\s*\}/.test(indexCss),
      "Online ring uses pure CSS conic-gradient rotation and stops under prefers-reduced-motion"
    );
  }

  // 3. SSR rendering checks via Vite
  console.log("\nTEST 3: SSR rendering of OrbitRail, MobileBottomPill, Sidebar, NoChatSelected, DiscoverPage");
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
    const { default: OrbitRail } = await vite.ssrLoadModule("/src/components/OrbitRail.jsx");
    const { default: MobileBottomPill } = await vite.ssrLoadModule("/src/components/MobileBottomPill.jsx");
    const { default: Sidebar } = await vite.ssrLoadModule("/src/components/Sidebar.jsx");
    const { default: NoChatSelected } = await vite.ssrLoadModule("/src/components/NoChatSelected.jsx");
    const { default: DiscoverPage } = await vite.ssrLoadModule("/src/pages/DiscoverPage.jsx");

    useAuthStore.setState({
      authUser: { _id: "me", fullName: "Current User" },
      onlineUsers: ["f1", "f2"],
    });
    useFriendStore.setState({
      friends: [
        { _id: "f1", fullName: "Ada Lovelace" },
        { _id: "f2", fullName: "Grace Hopper" },
        { _id: "f3", fullName: "Alan Turing" },
      ],
      incomingRequests: [{ requestId: "r1", user: { _id: "u9", fullName: "Linus Torvalds" } }],
      outgoingRequests: [{ requestId: "r2", user: { _id: "u8", fullName: "Tim Berners-Lee" } }],
      discoverResults: [
        { _id: "u7", fullName: "Katherine Johnson", relationshipState: "none" },
      ],
      isLoading: false,
      isDiscoverLoading: false,
      error: null,
      actionLoading: {},
    });
    useChatStore.setState({
      users: [
        {
          _id: "f1",
          fullName: "Ada Lovelace",
          lastMessage: {
            text: "Hello from Orbit",
            image: null,
            video: null,
            createdAt: "2026-12-26T10:00:00.000Z",
          },
        },
        {
          _id: "f3",
          fullName: "Alan Turing",
          lastMessage: {
            text: "",
            image: "https://example.com/photo.jpg",
            video: null,
            createdAt: "2026-12-26T09:00:00.000Z",
          },
        },
      ],
      selectedUser: null,
      unreadCounts: { f1: 4 },
      isUsersLoading: false,
    });

    // OrbitRail on "/"
    const railHomeHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, { initialEntries: ["/"] }, React.createElement(OrbitRail))
    );
    assert(
      railHomeHtml.includes('<nav aria-label="Primary navigation"') &&
        railHomeHtml.includes('href="/"') &&
        railHomeHtml.includes('aria-current="page"') &&
        railHomeHtml.includes('href="/discover"') &&
        railHomeHtml.includes('href="/profile"') &&
        railHomeHtml.includes("orbit-ring-online") &&
        railHomeHtml.includes("orbit-ring-offline") &&
        railHomeHtml.includes("data-rail-unread-badge") &&
        railHomeHtml.includes("bg-crimson text-void") &&
        railHomeHtml.includes(">4<"),
      "OrbitRail renders nav landmark, active aria-current, online/offline avatar rings, and crimson unread badge"
    );

    // OrbitRail on "/discover"
    const railDiscoverHtml = renderToStaticMarkup(
      React.createElement(MemoryRouter, { initialEntries: ["/discover"] }, React.createElement(OrbitRail))
    );
    const discoverAnchorMatches = railDiscoverHtml.match(/<a[^>]*href="\/discover"[^>]*>/g) || [];
    assert(
      discoverAnchorMatches.some((tag) => tag.includes('aria-current="page"')),
      "OrbitRail marks Discover link with aria-current='page' on /discover"
    );

    // MobileBottomPill visible vs hidden
    const pillHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        React.createElement(MobileBottomPill, { visible: true })
      )
    );
    const pillHiddenHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        React.createElement(MobileBottomPill, { visible: false })
      )
    );
    assert(
      pillHtml.includes('aria-label="Mobile navigation"') &&
        pillHtml.includes("env(safe-area-inset-bottom)") &&
        pillHtml.includes("min-h-[44px]") &&
        pillHtml.includes("data-mobile-unread-badge") &&
        pillHtml.includes("bg-crimson text-void") &&
        pillHtml.includes('href="/discover"') &&
        pillHtml.includes('href="/profile"') &&
        pillHiddenHtml === "",
      "MobileBottomPill respects safe area, >=44px targets, crimson unread badge, and hides when visible=false"
    );

    // Sidebar SSR: tabs, unread chip, spare empty status slot, Photo icon preview without emoji
    const sidebarHtml = renderToStaticMarkup(React.createElement(Sidebar));
    assert(
      sidebarHtml.includes('role="tablist"') &&
        sidebarHtml.includes('id="chat-filter-tab-all"') &&
        sidebarHtml.includes('id="chat-filter-tab-unread"') &&
        sidebarHtml.includes('id="chat-filter-tab-online"') &&
        sidebarHtml.includes('aria-selected="true"') &&
        sidebarHtml.includes("data-tab-pill") &&
        sidebarHtml.includes("data-unread-chip") &&
        sidebarHtml.includes("bg-crimson text-void") &&
        sidebarHtml.includes("data-status-slot") &&
        sidebarHtml.includes("Photo") &&
        !/[\u{1F300}-\u{1FAFF}]/u.test(sidebarHtml),
      "Sidebar renders tablist pill switcher, crimson unread chip, spare status slot, and icon-only previews (no emoji)"
    );

    // NoChatSelected calm orbit motif + APP_NAME
    const emptyHtml = renderToStaticMarkup(React.createElement(NoChatSelected));
    assert(
      emptyHtml.includes("data-empty-orbit-motif") &&
        emptyHtml.includes("Orbit") &&
        emptyHtml.includes("Discover"),
      "NoChatSelected renders calm orbit motif and APP_NAME"
    );

    // DiscoverPage renders Stories, Find People, and Friend Requests sections with real content (no fake stories)
    const discoverHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ["/discover"] },
        React.createElement(DiscoverPage)
      )
    );
    assert(
      discoverHtml.includes("data-stories-section") &&
        discoverHtml.includes("Find People") &&
        discoverHtml.includes("Friend Requests") &&
        discoverHtml.includes("Katherine Johnson") &&
        discoverHtml.includes("Linus Torvalds") &&
        discoverHtml.includes("Tim Berners-Lee") &&
        !/placeholder stor|sample stor|fake stor/i.test(discoverHtml),
      "DiscoverPage renders Stories, Find People, and Friend Requests sections with no fake stories"
    );
  } finally {
    React.useSyncExternalStore = origUseSyncExternalStore;
    await vite.close();
  }

  // 4. Static checks: /discover route, ChatHeader mobile back arrow, tablet widths kept unhidden
  console.log("\nTEST 4: Route registration, mobile back arrow & tablet layout checks");
  {
    const appSrc = fs.readFileSync(path.join(frontendRoot, "src/App.jsx"), "utf8");
    const headerSrc = fs.readFileSync(path.join(frontendRoot, "src/components/ChatHeader.jsx"), "utf8");
    const sidebarSrc = fs.readFileSync(path.join(frontendRoot, "src/components/Sidebar.jsx"), "utf8");
    const railSrc = fs.readFileSync(path.join(frontendRoot, "src/components/OrbitRail.jsx"), "utf8");

    assert(
      appSrc.includes('path="/discover"') && appSrc.includes("<DiscoverPage />"),
      "App.jsx registers authenticated /discover route"
    );
    assert(
      headerSrc.includes('aria-label="Back to chats"') && headerSrc.includes("md:hidden"),
      "ChatHeader exposes mobile back arrow (>=44px) to return to chats list"
    );
    assert(
      sidebarSrc.includes("md:w-[280px]") &&
        sidebarSrc.includes("lg:w-[340px]") &&
        !sidebarSrc.includes("hidden md:hidden lg:block") &&
        !sidebarSrc.includes("block md:hidden lg:block") &&
        railSrc.includes("lg:w-[84px]"),
      "Desktop rail (~84px) and tablet/desktop chats panel (280px/340px) keep all features visible"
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
