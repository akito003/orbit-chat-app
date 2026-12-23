/**
 * Automated Verification Suite for Voice Call History UI & Unread Rules (Frontend):
 * - MessageBubble rendering for completed, missed, cancelled, rejected (caller & callee)
 * - Time display, zero read-receipt indicator, and Call back button enabled/disabled states
 * - Sidebar preview labels & icons ("Voice call" vs "Missed voice call")
 * - Unread rules: missed call increments callee unread only; completed/rejected/cancelled do not
 * - Read receipts, delivery acks, visibility controller & typing logic ignore call messages safely
 */

import React from "react";
import path from "path";
import { fileURLToPath } from "url";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer as createViteServer } from "../node_modules/vite/dist/node/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendRoot = path.resolve(__dirname, "..");

const CALLER = "65000000000000000000000a";
const CALLEE = "65000000000000000000000b";
const PEER_CALLEE = { _id: CALLEE, fullName: "Bob", profilePic: "" };
const PEER_CALLER = { _id: CALLER, fullName: "Alice", profilePic: "" };

function makeMsgId(n) {
  return `6a00000000000000000000${n.toString(16).padStart(2, "0")}`;
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: CALL HISTORY FRONTEND TEST SUITE");
  console.log("=================================================\n");

  const vite = await createViteServer({
    root: frontendRoot,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });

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

  try {
    const { default: MessageBubble } = await vite.ssrLoadModule("/src/components/MessageBubble.jsx");
    const { default: Sidebar } = await vite.ssrLoadModule("/src/components/Sidebar.jsx");
    const { getReceiptStatus } = await vite.ssrLoadModule("/src/lib/receiptStatus.js");
    const { getCallSidebarPreview, getCallMessageDisplay } = await vite.ssrLoadModule(
      "/src/lib/callMessage.js"
    );
    const { createSeenVisibilityController } = await vite.ssrLoadModule(
      "/src/lib/seenVisibilityController.js"
    );
    const { useAuthStore } = await vite.ssrLoadModule("/src/store/useAuthStore.js");
    const { useChatStore } = await vite.ssrLoadModule("/src/store/useChatStore.js");
    const { useFriendStore } = await vite.ssrLoadModule("/src/store/useFriendStore.js");
    const { CALL_STATES, useCallStore } = await vite.ssrLoadModule("/src/store/useCallStore.js");

    // During renderToStaticMarkup, Zustand v5 reads api.getInitialState();
    // redirect getServerSnapshot to getSnapshot so SSR reflects live test store state.
    const origUseSyncExternalStore = React.useSyncExternalStore;
    React.useSyncExternalStore = (subscribe, getSnapshot) =>
      origUseSyncExternalStore(subscribe, getSnapshot, getSnapshot);

    function renderBubble(message, isOwn, selectedUser = PEER_CALLEE) {
      return renderToStaticMarkup(
        React.createElement(MessageBubble, { message, isOwn, selectedUser })
      );
    }

    // 1. MessageBubble rendering for every status & role
    console.log("TEST 1: MessageBubble labels, time, receipt exclusion & Call back states");
    {
      useFriendStore.setState({ friends: [PEER_CALLEE, PEER_CALLER] });
      useAuthStore.setState({ authUser: PEER_CALLER, onlineUsers: [CALLEE] });
      useCallStore.setState({ status: CALL_STATES.IDLE });

      const completedHtml = renderBubble(
        {
          _id: makeMsgId(1),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "completed", durationSeconds: 151 },
          receiptsTracked: true,
          deliveredAt: "2026-12-23T01:00:00.000Z",
          seenAt: "2026-12-23T01:01:00.000Z",
          createdAt: "2026-12-23T01:00:00.000Z",
        },
        true
      );
      assert(
        completedHtml.includes("Voice call 2:31") &&
          completedHtml.includes('aria-label="Call back"') &&
          !completedHtml.includes("data-receipt-status") &&
          !completedHtml.includes('disabled=""'),
        "Completed call renders 'Voice call 2:31', enabled Call back button, and zero receipt indicator"
      );

      const completedZero = getCallMessageDisplay(
        { type: "call", call: { mode: "audio", status: "completed", durationSeconds: 0 } },
        { isOwn: true }
      );
      assert(
        completedZero.label === "Voice call",
        "Completed call with 0s duration renders 'Voice call'"
      );

      const missedCallerHtml = renderBubble(
        {
          _id: makeMsgId(2),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "missed", durationSeconds: 0 },
          createdAt: "2026-12-23T01:05:00.000Z",
        },
        true
      );
      const missedCalleeHtml = renderBubble(
        {
          _id: makeMsgId(2),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "missed", durationSeconds: 0 },
          createdAt: "2026-12-23T01:05:00.000Z",
        },
        false,
        PEER_CALLER
      );
      assert(
        missedCallerHtml.includes("No answer") && missedCalleeHtml.includes("Missed voice call"),
        "Missed call renders 'No answer' to caller and 'Missed voice call' to callee"
      );

      const cancelledCallerHtml = renderBubble(
        {
          _id: makeMsgId(3),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "cancelled", durationSeconds: 0 },
          createdAt: "2026-12-23T01:10:00.000Z",
        },
        true
      );
      const cancelledCalleeHtml = renderBubble(
        {
          _id: makeMsgId(3),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "cancelled", durationSeconds: 0 },
          createdAt: "2026-12-23T01:10:00.000Z",
        },
        false,
        PEER_CALLER
      );
      assert(
        cancelledCallerHtml.includes("Cancelled call") &&
          cancelledCalleeHtml.includes("Missed voice call"),
        "Cancelled call renders 'Cancelled call' to caller and 'Missed voice call' to callee"
      );

      const rejectedHtml = renderBubble(
        {
          _id: makeMsgId(4),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "rejected", durationSeconds: 0 },
          createdAt: "2026-12-23T01:15:00.000Z",
        },
        true
      );
      assert(
        rejectedHtml.includes("Declined voice call"),
        "Rejected call renders 'Declined voice call'"
      );

      // Call back disabled when friend is offline
      useAuthStore.setState({ authUser: PEER_CALLER, onlineUsers: [] });
      const offlineHtml = renderBubble(
        {
          _id: makeMsgId(5),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "completed", durationSeconds: 10 },
          createdAt: "2026-12-23T01:20:00.000Z",
        },
        true
      );
      assert(
        offlineHtml.includes('disabled=""'),
        "Call back button is disabled when friend is offline"
      );

      // Call back disabled when another call is in progress
      useAuthStore.setState({ authUser: PEER_CALLER, onlineUsers: [CALLEE] });
      useCallStore.setState({ status: CALL_STATES.ACTIVE });
      const busyHtml = renderBubble(
        {
          _id: makeMsgId(6),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "missed", durationSeconds: 0 },
          createdAt: "2026-12-23T01:25:00.000Z",
        },
        true
      );
      assert(
        busyHtml.includes('disabled=""'),
        "Call back button is disabled when a call is already in progress"
      );
      useCallStore.setState({ status: CALL_STATES.IDLE });

      assert(
        getReceiptStatus(
          {
            _id: makeMsgId(7),
            senderId: CALLER,
            receiverId: CALLEE,
            type: "call",
            receiptsTracked: true,
            deliveredAt: "2026-12-23T01:00:00.000Z",
            seenAt: "2026-12-23T01:01:00.000Z",
          },
          { isOwn: true, selectedUser: PEER_CALLEE }
        ) === null,
        "getReceiptStatus always returns null for call messages"
      );
    }

    // 2. Sidebar preview rendering
    console.log("\nTEST 2: Sidebar preview for call messages");
    {
      const completedPreview = getCallSidebarPreview(
        {
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "completed", durationSeconds: 30 },
        },
        { authUserId: CALLEE }
      );
      const missedPreview = getCallSidebarPreview(
        {
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "missed", durationSeconds: 0 },
        },
        { authUserId: CALLEE }
      );
      const cancelledCalleePreview = getCallSidebarPreview(
        {
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "cancelled", durationSeconds: 0 },
        },
        { authUserId: CALLEE }
      );
      const cancelledCallerPreview = getCallSidebarPreview(
        {
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status: "cancelled", durationSeconds: 0 },
        },
        { authUserId: CALLER }
      );
      assert(
        completedPreview?.label === "Voice call" &&
          !completedPreview.isMissed &&
          missedPreview?.label === "Missed voice call" &&
          missedPreview.isMissed &&
          cancelledCalleePreview?.label === "Missed voice call" &&
          cancelledCallerPreview?.label === "Voice call",
        "getCallSidebarPreview resolves 'Voice call' and 'Missed voice call' accurately"
      );

      useAuthStore.setState({ authUser: PEER_CALLEE, onlineUsers: [CALLER] });
      useFriendStore.setState({
        friends: [PEER_CALLER],
        incomingRequests: [],
        outgoingRequests: [],
        isLoading: false,
        actionLoading: {},
      });
      useChatStore.setState({
        users: [
          {
            ...PEER_CALLER,
            lastMessage: {
              _id: makeMsgId(10),
              senderId: CALLER,
              receiverId: CALLEE,
              type: "call",
              call: { mode: "audio", status: "missed", durationSeconds: 0 },
              createdAt: "2026-12-23T01:30:00.000Z",
            },
          },
        ],
        selectedUser: null,
        isUsersLoading: false,
        unreadCounts: { [CALLER]: 1 },
      });
      const sidebarHtml = renderToStaticMarkup(React.createElement(Sidebar));
      assert(
        sidebarHtml.includes("Missed voice call") && sidebarHtml.includes("<svg"),
        "Sidebar renders 'Missed voice call' with phone icon instead of empty line"
      );

      useChatStore.setState({
        users: [
          {
            ...PEER_CALLER,
            lastMessage: {
              _id: makeMsgId(11),
              senderId: CALLER,
              receiverId: CALLEE,
              type: "call",
              call: { mode: "audio", status: "completed", durationSeconds: 60 },
              createdAt: "2026-12-23T01:35:00.000Z",
            },
          },
        ],
        unreadCounts: {},
      });
      const sidebarCompletedHtml = renderToStaticMarkup(React.createElement(Sidebar));
      assert(
        sidebarCompletedHtml.includes("Voice call"),
        "Sidebar renders 'Voice call' for completed call history entries"
      );
    }

    // 3. Unread rules, receipts & typing isolation in useChatStore + seenVisibilityController
    console.log("\nTEST 3: Unread rules, receipt exclusion & typing isolation");
    {
      const emitted = [];
      const mockSocket = {
        id: "sock_ch",
        connected: true,
        on() {},
        off() {},
        emit(ev, payload) {
          emitted.push({ ev, payload });
        },
      };

      // Switch to callee
      useAuthStore.setState({ authUser: PEER_CALLEE, socket: mockSocket });
      useChatStore.setState({
        users: [{ ...PEER_CALLER, lastMessage: null }],
        selectedUser: null,
        messages: [],
        unreadCounts: {},
        processedMessageIds: new Set(),
        typingUsers: { [CALLER]: true },
      });

      // Completed, rejected, cancelled must NOT increment unread, must NOT ack delivery, must NOT clear typing
      for (const [idx, status] of [
        [21, "completed"],
        [22, "rejected"],
        [23, "cancelled"],
      ]) {
        useChatStore.getState().handleIncomingMessage({
          _id: makeMsgId(idx),
          senderId: CALLER,
          receiverId: CALLEE,
          type: "call",
          call: { mode: "audio", status, durationSeconds: status === "completed" ? 12 : 0 },
          receiptsTracked: true, // even if mistakenly true, call messages must be ignored
          createdAt: "2026-12-23T02:00:00.000Z",
        });
      }
      assert(
        (useChatStore.getState().unreadCounts[CALLER] || 0) === 0 &&
          emitted.filter((e) => e.ev === "message:delivered").length === 0 &&
          useChatStore.getState().typingUsers[CALLER] === true,
        "Completed, rejected, and cancelled calls do not increment unread, emit delivery acks, or clear typing"
      );

      // Missed call DOES increment callee's unread count (still no delivery ack or typing clear)
      useChatStore.getState().handleIncomingMessage({
        _id: makeMsgId(24),
        senderId: CALLER,
        receiverId: CALLEE,
        type: "call",
        call: { mode: "audio", status: "missed", durationSeconds: 0 },
        receiptsTracked: false,
        createdAt: "2026-12-23T02:05:00.000Z",
      });
      assert(
        useChatStore.getState().unreadCounts[CALLER] === 1 &&
          emitted.filter((e) => e.ev === "message:delivered").length === 0 &&
          useChatStore.getState().typingUsers[CALLER] === true,
        "Missed call increments callee unread count without emitting delivery ack or clearing typing"
      );

      // Caller receiving their own missed call must NOT increment unread count
      useAuthStore.setState({ authUser: PEER_CALLER, socket: mockSocket });
      useChatStore.setState({
        users: [{ ...PEER_CALLEE, lastMessage: null }],
        selectedUser: null,
        unreadCounts: {},
        processedMessageIds: new Set(),
      });
      useChatStore.getState().handleIncomingMessage({
        _id: makeMsgId(25),
        senderId: CALLER,
        receiverId: CALLEE,
        type: "call",
        call: { mode: "audio", status: "missed", durationSeconds: 0 },
        receiptsTracked: false,
        createdAt: "2026-12-23T02:10:00.000Z",
      });
      assert(
        (useChatStore.getState().unreadCounts[CALLEE] || 0) === 0,
        "Missed call does NOT increment caller's unread count"
      );

      // seenVisibilityController ignores call messages completely
      const markedSeen = [];
      let observerCb = null;
      class FakeObserver {
        constructor(cb) {
          observerCb = cb;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      }
      const callMsgId = makeMsgId(30);
      const controller = createSeenVisibilityController({
        getContext: () => ({
          authUserId: CALLEE,
          selectedUser: PEER_CALLER,
          messages: [
            {
              _id: callMsgId,
              senderId: CALLER,
              receiverId: CALLEE,
              type: "call",
              call: { mode: "audio", status: "missed", durationSeconds: 0 },
              receiptsTracked: true,
              seenAt: null,
            },
          ],
        }),
        onMarkSeen: (ids) => {
          markedSeen.push(...ids);
          return ids;
        },
        ObserverClass: FakeObserver,
        doc: { visibilityState: "visible", addEventListener() {}, removeEventListener() {} },
      });
      const fakeEl = {};
      controller.setConversation(CALLER, {}, { isAi: false });
      controller.registerElement(callMsgId, fakeEl);
      observerCb?.([{ target: fakeEl, isIntersecting: true, intersectionRatio: 1 }]);
      controller.destroy();
      assert(
        markedSeen.length === 0,
        "seenVisibilityController ignores call messages even if receiptsTracked is true"
      );
    }

    // 4. Call back action triggers startVoiceCall
    console.log("\nTEST 4: Call back action starts voice call");
    {
      const emitted = [];
      const mockSocket = {
        id: "sock_cb",
        connected: true,
        on() {},
        off() {},
        emit(ev, payload) {
          emitted.push({ ev, payload });
        },
      };
      useAuthStore.setState({ authUser: PEER_CALLER, socket: mockSocket, onlineUsers: [CALLEE] });
      useCallStore.getState().resetCallState();
      const started = useCallStore.getState().startVoiceCall(PEER_CALLEE);
      assert(
        started &&
          useCallStore.getState().status === CALL_STATES.OUTGOING_RINGING &&
          emitted.some((e) => e.ev === "call:invite" && e.payload.toUserId === CALLEE),
        "Call back invokes startVoiceCall and emits call:invite"
      );
      useCallStore.getState().resetCallState();
    }

    React.useSyncExternalStore = origUseSyncExternalStore;
  } finally {
    await vite.close();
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
