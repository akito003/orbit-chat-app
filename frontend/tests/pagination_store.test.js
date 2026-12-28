/**
 * Automated Verification Suite for Frontend Message Pagination, Reconnect Backfill,
 * Bounded processedMessageIds Set, and ChatContainer Scroll Preservation.
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { useChatStore } from "../src/store/useChatStore.js";
import { useAuthStore } from "../src/store/useAuthStore.js";
import { axiosInstance } from "../src/lib/axios.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const USER_C = "65000000000000000000000c";

function makeMsgId(n) {
  return `6a000000000000000000${n.toString(16).padStart(4, "0")}`;
}

function createMockSocket() {
  const listeners = new Map();
  const emitted = [];
  return {
    id: "mock-socket-page",
    connected: true,
    listeners,
    emitted,
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    off(event, fn) {
      if (!fn) {
        listeners.delete(event);
        return;
      }
      listeners.set(
        event,
        (listeners.get(event) || []).filter((f) => f !== fn)
      );
    },
    emit(event, payload) {
      emitted.push({ event, payload });
    },
    trigger(event, payload) {
      for (const fn of listeners.get(event) || []) fn(payload);
    },
  };
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: FRONTEND PAGINATION & BOUNDED SET SUITE");
  console.log("=================================================\n");

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  [PASS] ${message}`);
      passed++;
    } else {
      console.error(`  [FAIL] ${message}`);
      failed++;
    }
  }

  const origAxiosGet = axiosInstance.get;

  function resetStores(authUserId = USER_B, socket = createMockSocket()) {
    useChatStore.getState().unsubscribeFromMessages();
    useAuthStore.setState({ authUser: null, socket: null, onlineUsers: [] });
    useChatStore.setState({
      messages: [],
      hasMoreMessages: false,
      nextMessageCursor: null,
      isLoadingOlderMessages: false,
      users: [],
      selectedUser: null,
      unreadCounts: {},
      processedMessageIds: new Set(),
      typingUsers: {},
    });
    useAuthStore.setState({
      authUser: { _id: authUserId, fullName: "User B" },
      socket,
    });
    return socket;
  }

  try {
    // 1. Initial getMessages requests limit=30 and loadOlderMessages prepends using before=nextCursor
    {
      const socket = resetStores(USER_B);
      useChatStore.getState().setSelectedUser({ _id: USER_A, fullName: "User A" });

      const calls = [];
      axiosInstance.get = async (url, config) => {
        calls.push({ url, params: config?.params });
        if (!config?.params?.before) {
          const initial = Array.from({ length: 30 }, (_, idx) => ({
            _id: makeMsgId(16 + idx),
            senderId: USER_A,
            receiverId: USER_B,
            text: `Msg ${16 + idx}`,
            receiptsTracked: true,
            deliveredAt: "2026-12-01T10:00:00.000Z",
            seenAt: null,
          }));
          return {
            data: {
              messages: initial,
              hasMore: true,
              nextCursor: makeMsgId(16),
            },
          };
        }
        const older = Array.from({ length: 15 }, (_, idx) => ({
          _id: makeMsgId(1 + idx),
          senderId: USER_A,
          receiverId: USER_B,
          text: `Msg ${1 + idx}`,
          receiptsTracked: true,
          deliveredAt: idx === 0 ? null : "2026-12-01T10:00:00.000Z",
          seenAt: null,
        }));
        return {
          data: {
            messages: older,
            hasMore: false,
            nextCursor: null,
          },
        };
      };

      await useChatStore.getState().getMessages(USER_A);
      let state = useChatStore.getState();
      assert(
        calls[0].params?.limit === 30 &&
          state.messages.length === 30 &&
          state.hasMoreMessages === true &&
          state.nextMessageCursor === makeMsgId(16),
        "1. getMessages requests limit=30 and stores latest 30 + hasMore + nextCursor"
      );

      await useChatStore.getState().loadOlderMessages();
      state = useChatStore.getState();
      assert(
        calls[1].params?.before === makeMsgId(16) &&
          calls[1].params?.limit === 30 &&
          state.messages.length === 45 &&
          state.messages[0]._id === makeMsgId(1) &&
          state.messages[44]._id === makeMsgId(45) &&
          state.hasMoreMessages === false &&
          state.nextMessageCursor === null &&
          state.isLoadingOlderMessages === false,
        "1. loadOlderMessages prepends older messages ascending and updates cursor state"
      );
      assert(
        socket.emitted.some(
          (e) => e.event === "message:delivered" && e.payload.messageId === makeMsgId(1)
        ),
        "1. loadOlderMessages emits delivery ack for newly loaded undelivered incoming messages"
      );

      // Calling loadOlderMessages again when hasMore=false is a no-op
      const extraCallsBefore = calls.length;
      await useChatStore.getState().loadOlderMessages();
      assert(
        calls.length === extraCallsBefore,
        "1. loadOlderMessages skips network call when hasMoreMessages is false"
      );
    }

    // 2. Stale loadOlderMessages ignored if conversation switches mid-flight
    {
      resetStores(USER_B);
      useChatStore.getState().setSelectedUser({ _id: USER_A });
      useChatStore.setState({
        messages: [{ _id: makeMsgId(10), senderId: USER_A, receiverId: USER_B }],
        hasMoreMessages: true,
        nextMessageCursor: makeMsgId(10),
      });

      let resolveOlder;
      axiosInstance.get = () =>
        new Promise((res) => {
          resolveOlder = res;
        });

      const pending = useChatStore.getState().loadOlderMessages();
      useChatStore.getState().setSelectedUser({ _id: USER_C });

      resolveOlder({
        data: {
          messages: [{ _id: makeMsgId(9), senderId: USER_A, receiverId: USER_B }],
          hasMore: false,
          nextCursor: null,
        },
      });
      await pending;

      assert(
        useChatStore.getState().messages.length === 0 &&
          useChatStore.getState().selectedUser?._id === USER_C,
        "2. Conversation switch mid-flight discards stale loadOlderMessages response"
      );
    }

    // 3. Reconnect backfill uses `after` cursor and appends missed messages without duplicates
    {
      const socket = resetStores(USER_B);
      useChatStore.getState().setSelectedUser({ _id: USER_A });
      useChatStore.getState().subscribeToMessages();

      useChatStore.setState({
        messages: [
          { _id: makeMsgId(50), senderId: USER_A, receiverId: USER_B, receiptsTracked: true, deliveredAt: "2026-12-01T10:00:00.000Z" },
        ],
        processedMessageIds: new Set([makeMsgId(50)]),
      });

      const calls = [];
      axiosInstance.get = async (url, config) => {
        if (url === "/messages/users") {
          return { data: [] };
        }
        calls.push(config?.params);
        return {
          data: {
            messages: [
              { _id: makeMsgId(51), senderId: USER_A, receiverId: USER_B, receiptsTracked: true, deliveredAt: null, seenAt: null },
              { _id: makeMsgId(52), senderId: USER_A, receiverId: USER_B, receiptsTracked: true, deliveredAt: null, seenAt: null },
            ],
            hasMore: false,
            nextCursor: null,
          },
        };
      };

      // Simulate genuine disconnect -> reconnect
      socket.trigger("disconnect");
      socket.trigger("connect");
      await new Promise((r) => setTimeout(r, 20));

      const state = useChatStore.getState();
      assert(
        calls.length === 2 &&
          calls[0]?.after === makeMsgId(50) &&
          calls[1]?.limit === 30 &&
          state.messages.length === 3 &&
          state.messages[2]._id === makeMsgId(52) &&
          state.processedMessageIds.has(makeMsgId(52)),
        "3. Socket disconnect->connect triggers after-cursor backfill + latest-page deletion refresh and updates processedMessageIds"
      );
      useChatStore.getState().unsubscribeFromMessages();
    }

    // 4. processedMessageIds is bounded to 2000 (drops oldest)
    {
      resetStores(USER_B);
      useChatStore.getState().setSelectedUser({ _id: USER_A });

      for (let i = 1; i <= 2005; i++) {
        useChatStore.getState().handleIncomingMessage({
          _id: makeMsgId(i),
          senderId: USER_A,
          receiverId: USER_B,
          text: `Stream ${i}`,
        });
      }

      const set = useChatStore.getState().processedMessageIds;
      assert(
        set.size === 2000 &&
          !set.has(makeMsgId(1)) &&
          !set.has(makeMsgId(5)) &&
          set.has(makeMsgId(6)) &&
          set.has(makeMsgId(2005)),
        "4. processedMessageIds caps at 2000 entries and evicts the oldest 5 IDs"
      );

      // Recent message inside cap is still deduplicated
      const lenBeforeDup = useChatStore.getState().messages.length;
      useChatStore.getState().handleIncomingMessage({
        _id: makeMsgId(2005),
        senderId: USER_A,
        receiverId: USER_B,
        text: "Duplicate recent",
      });
      assert(
        useChatStore.getState().messages.length === lenBeforeDup,
        "4. Deduplication remains active for IDs within the 2000-entry bound"
      );
    }

    // 5. ChatContainer.jsx infinite scroll & scroll preservation hooks
    {
      const containerSrc = fs.readFileSync(
        path.resolve(__dirname, "../src/components/ChatContainer.jsx"),
        "utf8"
      );
      assert(
        containerSrc.includes("loadOlderMessages") &&
          containerSrc.includes("onScroll={handleScroll}") &&
          containerSrc.includes("useLayoutEffect") &&
          containerSrc.includes("container.scrollHeight - pending.scrollHeight") &&
          containerSrc.includes("container.scrollTop <= 80"),
        "5. ChatContainer integrates top-scroll infinite loading and useLayoutEffect scroll preservation"
      );
    }
  } finally {
    useChatStore.getState().unsubscribeFromMessages();
    axiosInstance.get = origAxiosGet;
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
