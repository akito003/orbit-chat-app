/**
 * Automated Verification Suite for Socket.IO Reconnect Reliability:
 * - Dynamic auth callback fetching fresh Clerk token on connect and reconnect
 * - Bounded retry and graceful handling of getToken() / connect_error failures
 * - Reconnect-only backfill of open chat (after cursor), sidebar + unread sync, & friend refresh
 * - Connection banner state transitions driven by socket events and navigator.onLine
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { useAuthStore, MAX_AUTH_RETRY_ATTEMPTS } from "../src/store/useAuthStore.js";
import { useChatStore } from "../src/store/useChatStore.js";
import { useFriendStore } from "../src/store/useFriendStore.js";
import { axiosInstance } from "../src/lib/axios.js";
import { getConnectionBannerState } from "../src/lib/connectionStatus.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const USER_C = "65000000000000000000000c";

function makeMsgId(n) {
  return `6500000000000000000${n.toString(16).padStart(5, "0")}`;
}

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

function createMockSocket() {
  const listeners = new Map();
  const emitted = [];
  let connectCount = 0;
  let disconnectCount = 0;

  return {
    id: `sock_${Math.random().toString(36).slice(2, 8)}`,
    connected: false,
    listeners,
    emitted,
    get connectCount() {
      return connectCount;
    },
    get disconnectCount() {
      return disconnectCount;
    },
    connect() {
      connectCount++;
    },
    disconnect() {
      disconnectCount++;
      this.connected = false;
    },
    emit(event, payload) {
      emitted.push({ event, payload });
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    off(event, fn) {
      if (!fn) {
        listeners.delete(event);
        return;
      }
      const list = listeners.get(event) || [];
      listeners.set(
        event,
        list.filter((cb) => cb !== fn)
      );
    },
    trigger(event, arg) {
      if (event === "connect") this.connected = true;
      if (event === "disconnect") this.connected = false;
      const list = listeners.get(event) || [];
      for (const cb of [...list]) cb(arg);
    },
  };
}

function createWindowNavigatorMock(initialOnline = true) {
  const listeners = new Map();
  let online = initialOnline;

  const mockWindow = {
    addEventListener(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    trigger(event) {
      if (event === "offline") online = false;
      if (event === "online") online = true;
      for (const fn of [...(listeners.get(event) || [])]) fn();
    },
  };

  const mockNavigator = {
    get onLine() {
      return online;
    },
  };

  return {
    mockWindow,
    mockNavigator,
    setOnline(val) {
      online = val;
    },
  };
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: SOCKET RECONNECT RELIABILITY SUITE");
  console.log("=================================================");

  const origAxiosGet = axiosInstance.get;
  const hadOrigWindow = "window" in globalThis;
  const origWindow = globalThis.window;
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  const mockEnv = createWindowNavigatorMock(true);
  globalThis.window = mockEnv.mockWindow;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: mockEnv.mockNavigator,
  });

  try {
    // 1. Dynamic auth callback fetches fresh token on initial connect and reconnect after expiry
    {
      useAuthStore.getState().clearAuth();
      useAuthStore.setState({ authUser: { _id: USER_B, fullName: "User B" } });

      const tokenCalls = [];
      let tokenCounter = 0;
      useAuthStore.getState().setGetToken(async (opts) => {
        tokenCalls.push(opts || null);
        tokenCounter++;
        return `clerk_jwt_${tokenCounter}`;
      });

      let capturedUrlArg;
      let capturedOptions = null;
      const socket = createMockSocket();
      const mockIo = (urlOrOpts, maybeOpts) => {
        if (typeof urlOrOpts === "string") {
          capturedUrlArg = urlOrOpts;
          capturedOptions = maybeOpts;
        } else {
          capturedUrlArg = undefined;
          capturedOptions = urlOrOpts;
        }
        return socket;
      };

      await useAuthStore.getState().connectSocket({
        ioClient: mockIo,
        authRetryDelayMs: 15,
      });

      assert(
        capturedUrlArg === undefined &&
          typeof capturedOptions?.auth === "function" &&
          capturedOptions?.autoConnect === false &&
          capturedOptions?.reconnection === true,
        "1. Socket uses same-origin io(opts) with callback auth, autoConnect: false, and reconnection: true"
      );

      const initialConnectCount = socket.connectCount;

      let cbPayload1 = null;
      await capturedOptions.auth((p) => {
        cbPayload1 = p;
      });
      assert(
        cbPayload1?.token === "clerk_jwt_1" && tokenCalls.length === 1,
        "1. Initial connect invokes auth callback and retrieves first Clerk token"
      );

      // Simulate server rejecting expired token with connect_error -> schedules retry & next auth(cb) uses skipCache: true
      socket.trigger("connect_error", {
        message: "Authentication error: Token expired",
        data: { code: "TOKEN_EXPIRED" },
      });

      assert(
        useAuthStore.getState().connectionStatus === "reconnecting",
        "1. Auth connect_error transitions connectionStatus to reconnecting"
      );

      await new Promise((r) => setTimeout(r, 30));
      assert(
        socket.connectCount === initialConnectCount + 1,
        "1. Auth connect_error schedules explicit socket.connect() retry"
      );

      let cbPayload2 = null;
      await capturedOptions.auth((p) => {
        cbPayload2 = p;
      });
      assert(
        cbPayload2?.token === "clerk_jwt_2" &&
          tokenCalls[1]?.skipCache === true,
        "1. Reconnect auth callback calls getToken({ skipCache: true }) and supplies refreshed token"
      );

      socket.trigger("connect");
      assert(
        useAuthStore.getState().connectionStatus === "connected" &&
          useAuthStore.getState().socketError === null,
        "1. Successful reconnect restores connectionStatus='connected' and clears socketError"
      );

      // Subsequent disconnect -> reconnect calls auth(cb) again cleanly
      socket.trigger("disconnect", "transport close");
      assert(
        useAuthStore.getState().connectionStatus === "reconnecting",
        "1. Transport disconnect transitions connectionStatus to reconnecting"
      );

      let cbPayload3 = null;
      await capturedOptions.auth((p) => {
        cbPayload3 = p;
      });
      assert(
        cbPayload3?.token === "clerk_jwt_3" && tokenCalls.length === 3,
        "1. Subsequent reconnect attempt invokes getToken() again for latest token"
      );

      useAuthStore.getState().clearAuth();
    }

    // 2. Bounded auth retries on connect_error & graceful getToken failure (no infinite loop)
    {
      useAuthStore.getState().clearAuth();
      useAuthStore.setState({ authUser: { _id: USER_B, fullName: "User B" } });
      useAuthStore.getState().setGetToken(async () => "stale_token");

      let capturedOptions = null;
      const socket = createMockSocket();
      await useAuthStore.getState().connectSocket({
        ioClient: (urlOrOpts, maybeOpts) => {
          capturedOptions = typeof urlOrOpts === "string" ? maybeOpts : urlOrOpts;
          return socket;
        },
      });

      for (let i = 1; i <= MAX_AUTH_RETRY_ATTEMPTS; i++) {
        await capturedOptions.auth(() => {});
        socket.trigger("connect_error", {
          message: "Authentication error: Token expired",
          data: { code: "TOKEN_EXPIRED" },
        });
      }
      assert(
        socket.disconnectCount === 0 &&
          useAuthStore.getState().connectionStatus === "reconnecting",
        "2. Client retries up to MAX_AUTH_RETRY_ATTEMPTS without prematurely disconnecting"
      );

      await capturedOptions.auth(() => {});
      socket.trigger("connect_error", {
        message: "Authentication error: Token expired",
        data: { code: "TOKEN_EXPIRED" },
      });
      assert(
        socket.disconnectCount === 1 &&
          useAuthStore.getState().connectionStatus === "auth_failed",
        "2. Exceeding MAX_AUTH_RETRY_ATTEMPTS calls socket.disconnect() and sets auth_failed"
      );

      // Graceful getToken() exception handling without infinite retry loop
      useAuthStore.getState().clearAuth();
      useAuthStore.setState({ authUser: { _id: USER_B, fullName: "User B" } });
      useAuthStore.getState().setGetToken(async () => {
        throw new Error("Clerk session unavailable");
      });

      let throwOpts = null;
      const throwSocket = createMockSocket();
      await useAuthStore.getState().connectSocket({
        ioClient: (urlOrOpts, maybeOpts) => {
          throwOpts = typeof urlOrOpts === "string" ? maybeOpts : urlOrOpts;
          return throwSocket;
        },
      });

      const settledPayloads = [];
      for (let i = 0; i <= MAX_AUTH_RETRY_ATTEMPTS; i++) {
        await throwOpts.auth((p) => settledPayloads.push(p));
        throwSocket.trigger("connect_error", {
          message: "Authentication error: No token provided",
          data: { code: "NO_TOKEN" },
        });
      }
      assert(
        settledPayloads.length === MAX_AUTH_RETRY_ATTEMPTS + 1 &&
          settledPayloads.every((p) => p && p.token === undefined) &&
          throwSocket.disconnectCount === 1 &&
          useAuthStore.getState().connectionStatus === "auth_failed",
        "2. Repeated getToken() errors always settle cb({}), stop after MAX_AUTH_RETRY_ATTEMPTS, and avoid infinite loops"
      );

      useAuthStore.getState().clearAuth();
    }

    // 3. Reconnect backfill: skipped on first connect; on reconnect refetches sidebar/unread, backfills open chat without duplicates/order drift, and refreshes friends
    {
      useAuthStore.getState().clearAuth();
      useFriendStore.getState().clearFriendState();

      const socket = createMockSocket();
      useAuthStore.setState({
        authUser: { _id: USER_B, fullName: "User B" },
        socket,
      });

      const requestedUrls = [];
      axiosInstance.get = async (url, config) => {
        requestedUrls.push({ url, params: config?.params || null });
        if (url === `/messages/${USER_A}`) {
          return {
            data: {
              messages: [
                // Include duplicate m50 & new missed m51 (older timestamp than concurrent socket m52)
                {
                  _id: makeMsgId(50),
                  senderId: USER_A,
                  receiverId: USER_B,
                  text: "Old already loaded",
                  createdAt: "2026-12-01T10:00:00.000Z",
                  receiptsTracked: true,
                  deliveredAt: "2026-12-01T10:00:01.000Z",
                  seenAt: null,
                },
                {
                  _id: makeMsgId(51),
                  senderId: USER_A,
                  receiverId: USER_B,
                  text: "Missed offline",
                  createdAt: "2026-12-01T10:01:00.000Z",
                  receiptsTracked: true,
                  deliveredAt: null,
                  seenAt: null,
                },
              ],
              hasMore: false,
              nextCursor: null,
            },
          };
        }
        if (url === "/messages/users") {
          return {
            data: [
              {
                _id: USER_C,
                fullName: "User C",
                lastMessage: {
                  _id: makeMsgId(90),
                  senderId: USER_C,
                  receiverId: USER_B,
                  text: "Ping while offline",
                  createdAt: "2026-12-01T10:03:00.000Z",
                  receiptsTracked: true,
                  deliveredAt: null,
                  seenAt: null,
                },
              },
              {
                _id: USER_A,
                fullName: "User A",
                lastMessage: {
                  _id: makeMsgId(51),
                  senderId: USER_A,
                  receiverId: USER_B,
                  text: "Missed offline",
                  createdAt: "2026-12-01T10:01:00.000Z",
                },
              },
            ],
          };
        }
        if (url === "/friends") {
          return {
            data: [{ _id: USER_A, fullName: "User A", isOnline: true }],
          };
        }
        if (url === "/friends/requests") {
          return {
            data: { incoming: [{ requestId: "req_1", user: { _id: USER_C } }], outgoing: [] },
          };
        }
        return { data: [] };
      };

      useChatStore.getState().setSelectedUser({ _id: USER_A, fullName: "User A" });
      useChatStore.setState({
        messages: [
          {
            _id: makeMsgId(50),
            senderId: USER_A,
            receiverId: USER_B,
            text: "Old already loaded",
            createdAt: "2026-12-01T10:00:00.000Z",
            receiptsTracked: true,
            deliveredAt: "2026-12-01T10:00:01.000Z",
          },
          // Simulate concurrent live socket message arrived just ahead of backfill merge
          {
            _id: makeMsgId(52),
            senderId: USER_A,
            receiverId: USER_B,
            text: "Live on reconnect",
            createdAt: "2026-12-01T10:02:00.000Z",
            receiptsTracked: true,
            deliveredAt: "2026-12-01T10:02:00.000Z",
          },
        ],
        processedMessageIds: new Set([makeMsgId(50), makeMsgId(52)]),
      });

      useChatStore.getState().subscribeToMessages();
      useFriendStore.getState().subscribeToFriendEvents();

      // First connect must NOT run reconnect backfill/refetches
      socket.trigger("connect");
      await new Promise((r) => setTimeout(r, 20));
      assert(
        requestedUrls.length === 0,
        "3. Initial connect does NOT trigger reconnect backfill or refetches"
      );

      // Disconnect followed by Reconnect MUST trigger open chat backfill, sidebar/unread refetch, and friend refresh
      socket.trigger("disconnect", "transport close");
      socket.trigger("connect");
      await new Promise((r) => setTimeout(r, 30));

      const msgCall = requestedUrls.find((r) => r.url === `/messages/${USER_A}`);
      const usersCall = requestedUrls.find((r) => r.url === "/messages/users");
      const friendsCall = requestedUrls.find((r) => r.url === "/friends");
      const reqsCall = requestedUrls.find((r) => r.url === "/friends/requests");

      assert(
        Boolean(msgCall && msgCall.params?.after === makeMsgId(52)) &&
          Boolean(usersCall && friendsCall && reqsCall),
        "3. Reconnect uses newest message ID as after cursor and refetches sidebar, friends, and friend requests"
      );

      const chatState = useChatStore.getState();
      assert(
        chatState.messages.length === 3 &&
          chatState.messages[0]._id === makeMsgId(50) &&
          chatState.messages[1]._id === makeMsgId(51) &&
          chatState.messages[2]._id === makeMsgId(52),
        "3. Backfill merges without duplicates and keeps chronological ascending order"
      );

      assert(
        chatState.users[0]._id === USER_C &&
          chatState.unreadCounts[USER_C] === 1 &&
          (chatState.unreadCounts[USER_A] || 0) === 0,
        "3. Reconnect updates sidebar users, increments unread for missed unseen peer message, and keeps active chat unread at 0"
      );

      assert(
        socket.emitted.some(
          (e) => e.event === "message:delivered" && e.payload?.messageId === makeMsgId(51)
        ) &&
          socket.emitted.some(
            (e) => e.event === "message:delivered" && e.payload?.messageId === makeMsgId(90)
          ),
        "3. Delivery acknowledgments emitted for newly backfilled and sidebar-synced incoming messages"
      );

      const friendState = useFriendStore.getState();
      assert(
        friendState.friends.length === 1 &&
          friendState.friends[0]._id === USER_A &&
          friendState.incomingRequests.length === 1,
        "3. Friend list and friend requests refreshed on reconnect"
      );

      useChatStore.getState().unsubscribeFromMessages();
      useFriendStore.getState().unsubscribeFromFriendEvents();
      useAuthStore.getState().clearAuth();
    }

    // 4. Connection banner state transitions & navigator.onLine events
    {
      assert(
        getConnectionBannerState({
          authUser: null,
          isOnline: false,
          connectionStatus: "offline",
        }) === null,
        "4. Banner hidden when unauthenticated"
      );
      assert(
        getConnectionBannerState({
          authUser: { _id: USER_B },
          isOnline: false,
          connectionStatus: "reconnecting",
        })?.label === "You're offline",
        "4. Banner displays 'You're offline' when navigator.onLine is false"
      );
      assert(
        getConnectionBannerState({
          authUser: { _id: USER_B },
          isOnline: true,
          connectionStatus: "reconnecting",
        })?.label === "Reconnecting...",
        "4. Banner displays 'Reconnecting...' when online and reconnecting"
      );
      assert(
        getConnectionBannerState({
          authUser: { _id: USER_B },
          isOnline: true,
          connectionStatus: "auth_failed",
        })?.variant === "error",
        "4. Banner displays error prompt when auth retries are exhausted"
      );
      assert(
        getConnectionBannerState({
          authUser: { _id: USER_B },
          isOnline: true,
          connectionStatus: "connected",
        }) === null,
        "4. Banner hidden when online and connected"
      );

      // Drive live store transitions via offline -> online -> connect
      useAuthStore.getState().clearAuth();
      useAuthStore.setState({ authUser: { _id: USER_B, fullName: "User B" } });
      useAuthStore.getState().setGetToken(async () => "jwt_online");

      const netSocket = createMockSocket();
      await useAuthStore.getState().connectSocket({ ioClient: () => netSocket });

      netSocket.trigger("connect");
      assert(
        getConnectionBannerState(useAuthStore.getState()) === null,
        "4. Connected store hides banner"
      );

      const connectCallsBeforeOffline = netSocket.connectCount;
      mockEnv.mockWindow.trigger("offline");
      netSocket.trigger("disconnect", "transport close");
      assert(
        getConnectionBannerState(useAuthStore.getState())?.label === "You're offline",
        "4. window 'offline' + disconnect keeps banner in 'You're offline'"
      );

      mockEnv.mockWindow.trigger("online");
      assert(
        getConnectionBannerState(useAuthStore.getState())?.label === "Reconnecting..." &&
          netSocket.connectCount === connectCallsBeforeOffline + 1,
        "4. window 'online' event switches banner to 'Reconnecting...' and triggers reconnect"
      );

      netSocket.trigger("connect");
      assert(
        getConnectionBannerState(useAuthStore.getState()) === null,
        "4. Re-establishing socket connection clears banner back to hidden"
      );

      const homeSrc = fs.readFileSync(
        path.resolve(__dirname, "../src/pages/HomePage.jsx"),
        "utf8"
      );
      assert(
        homeSrc.includes("<ConnectionBanner />"),
        "4. HomePage renders ConnectionBanner"
      );

      useAuthStore.getState().clearAuth();
    }
  } finally {
    axiosInstance.get = origAxiosGet;
    useChatStore.getState().unsubscribeFromMessages();
    useFriendStore.getState().unsubscribeFromFriendEvents();
    useAuthStore.getState().clearAuth();

    if (hadOrigWindow) {
      globalThis.window = origWindow;
    } else {
      delete globalThis.window;
    }
    if (origNavDesc) {
      Object.defineProperty(globalThis, "navigator", origNavDesc);
    } else {
      delete globalThis.navigator;
    }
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
