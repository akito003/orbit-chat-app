/**
 * Automated Verification Suite for 1:1 Voice Call WebRTC Signaling & Metered ICE Endpoint.
 * Uses real Socket.IO Server + Client instances with createCallManager, plus unit tests
 * for fake-timer 30s ring timeout, invite rate-limit cleanup, and Metered ICE caching/fallback.
 */

import http from "http";
import express from "express";
import { mock } from "node:test";
import { Server } from "socket.io";
import { io as Client } from "../../frontend/node_modules/socket.io-client/build/esm/index.js";
import { createCallManager } from "../src/lib/socket.js";
import { CALL_RING_TIMEOUT_MS } from "../src/lib/callManager.js";
import {
  createIceServersService,
  FALLBACK_ICE_SERVERS,
  DEFAULT_ICE_CACHE_TTL_MS,
} from "../src/services/iceServers.service.js";
import { getIceServersController } from "../src/controllers/call.controller.js";
import { removeFriend } from "../src/controllers/friend.controller.js";
import { createRateLimiter } from "../src/middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../src/config/rateLimits.config.js";

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const USER_C = "65000000000000000000000c";
const USER_OFFLINE = "65000000000000000000000d";

const USERS_MAP = {
  [USER_A]: { _id: USER_A, fullName: "Alice", profilePic: "https://cdn.example/a.png" },
  [USER_B]: { _id: USER_B, fullName: "Bob", profilePic: "https://cdn.example/b.png" },
  [USER_C]: { _id: USER_C, fullName: "Charlie", profilePic: "https://cdn.example/c.png" },
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function onceEvent(socket, event, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for socket event '${event}'`)),
      timeoutMs
    );
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function connectClient(serverUrl, userId) {
  return new Promise((resolve, reject) => {
    const client = Client(serverUrl, {
      transports: ["websocket"],
      auth: { userId },
      reconnection: false,
    });
    const timer = setTimeout(
      () => reject(new Error(`Client ${userId} failed to connect`)),
      3000
    );
    client.on("connect", () => {
      clearTimeout(timer);
      resolve(client);
    });
    client.on("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: 1:1 VOICE CALL SIGNALING & ICE SUITE");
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

  // ---------------------------------------------------------------------------
  // PART 1: Live Socket.IO Server + Client Tests (createCallManager)
  // ---------------------------------------------------------------------------
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });

  const testSocketMap = new Map();
  let inviteCounter = 0;
  const callManager = createCallManager(io, testSocketMap, {
    areFriends: async (a, b) => {
      const pair = [a, b].sort().join(":");
      return (
        pair === [USER_A, USER_B].sort().join(":") ||
        pair === [USER_B, USER_C].sort().join(":") ||
        pair === [USER_A, USER_OFFLINE].sort().join(":")
      );
    },
    generateCallId: () => `call_${++inviteCounter}`,
  });

  io.use((socket, next) => {
    const uid = socket.handshake.auth?.userId;
    if (!uid || !USERS_MAP[uid]) {
      return next(new Error("Unauthorized"));
    }
    socket.userId = uid;
    socket.user = USERS_MAP[uid];
    return next();
  });

  io.on("connection", (socket) => {
    const uid = socket.userId;
    socket.join(uid);
    if (!testSocketMap.has(uid)) {
      testSocketMap.set(uid, new Set());
    }
    testSocketMap.get(uid).add(socket.id);

    callManager.attachSocketHandlers(socket);

    socket.on("disconnect", () => {
      const sockets = testSocketMap.get(uid);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          testSocketMap.delete(uid);
          callManager.handleUserLastDisconnect(uid);
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const SERVER_URL = `http://127.0.0.1:${server.address().port}`;

  let clientA = null;
  let clientB1 = null;
  let clientB2 = null;
  let clientC = null;

  try {
    clientA = await connectClient(SERVER_URL, USER_A);
    clientB1 = await connectClient(SERVER_URL, USER_B);
    clientB2 = await connectClient(SERVER_URL, USER_B);
    clientC = await connectClient(SERVER_URL, USER_C);

    // 1. Rejection guards: not friends, offline, self-call, unsupported mode, malformed payloads
    console.log("TEST 1: Invite validation (not_friends, offline, self-call, mode, malformed)");
    {
      const notFriendsPromise = onceEvent(clientA, "call:unavailable");
      clientA.emit("call:invite", { toUserId: USER_C, mode: "audio" });
      const resNotFriends = await notFriendsPromise;
      assert(
        resNotFriends.reason === "not_friends",
        "Non-friend call returns call:unavailable reason='not_friends'"
      );

      const offlinePromise = onceEvent(clientA, "call:unavailable");
      clientA.emit("call:invite", { toUserId: USER_OFFLINE, mode: "audio" });
      const resOffline = await offlinePromise;
      assert(
        resOffline.reason === "offline",
        "Offline friend returns call:unavailable reason='offline'"
      );

      const selfErrPromise = onceEvent(clientA, "call:error");
      clientA.emit("call:invite", { toUserId: USER_A, mode: "audio" });
      const selfErr = await selfErrPromise;
      assert(
        selfErr.code === "INVALID_TARGET",
        "Self-call is rejected cleanly with call:error"
      );

      const modeErrPromise = onceEvent(clientA, "call:error");
      clientA.emit("call:invite", { toUserId: USER_B, mode: "screenshare" });
      const modeErr = await modeErrPromise;
      assert(
        modeErr.code === "INVALID_MODE",
        "Unsupported mode ('screenshare') is rejected cleanly with call:error"
      );

      const badPayloadPromise = onceEvent(clientA, "call:error");
      clientA.emit("call:invite", "not-an-object");
      const badPayloadErr = await badPayloadPromise;
      assert(
        badPayloadErr.code === "INVALID_PAYLOAD" &&
          callManager._state.activeCalls.size === 0 &&
          callManager._state.userActiveCall.size === 0,
        "Malformed payload triggers call:error without crashing or leaving busy state"
      );
    }

    // 2. Happy path, multi-tab handled, busy check, signal security, and hangup
    console.log("\nTEST 2: Happy path (invite, multi-tab handled, busy, signal checks, hangup)");
    {
      const incomingB1 = onceEvent(clientB1, "call:incoming");
      const incomingB2 = onceEvent(clientB2, "call:incoming");
      const ringingA = onceEvent(clientA, "call:ringing");

      // Include spoofed fromUserId to verify server ignores payload identity
      clientA.emit("call:invite", {
        toUserId: USER_B,
        mode: "audio",
        fromUserId: USER_C,
      });

      const [inc1, inc2, ring] = await Promise.all([incomingB1, incomingB2, ringingA]);
      assert(
        inc1.callId === ring.callId &&
          inc2.callId === ring.callId &&
          inc1.mode === "audio" &&
          inc1.from?._id === USER_A &&
          inc1.from?.fullName === "Alice",
        "Invite emits call:incoming with verified caller info to all callee sockets and call:ringing to caller"
      );

      const callId = ring.callId;

      // Busy check while ringing (caller A busy AND callee B busy when C invites B)
      clientA.emit("call:invite", { toUserId: USER_OFFLINE, mode: "audio" });
      const busyResA = await onceEvent(clientA, "call:unavailable");
      assert(
        busyResA.reason === "busy",
        "Caller who is already in a call receives reason='busy'"
      );

      const busyCheckC = onceEvent(clientC, "call:unavailable");
      clientC.emit("call:invite", { toUserId: USER_B, mode: "audio" });
      const busyResC = await busyCheckC;
      assert(
        busyResC.reason === "busy",
        "Inviting a callee who is already in a call returns reason='busy'"
      );

      // Non-participant signal rejected
      const nonPartErrPromise = onceEvent(clientC, "call:error");
      let relayedToB = false;
      const unexpectedRelayListener = () => {
        relayedToB = true;
      };
      clientB1.on("call:signal", unexpectedRelayListener);
      clientC.emit("call:signal", { callId, data: { type: "offer", sdp: "evil" } });
      const nonPartErr = await nonPartErrPromise;
      await wait(40);
      clientB1.off("call:signal", unexpectedRelayListener);
      assert(
        nonPartErr.code === "FORBIDDEN" && !relayedToB,
        "Non-participant call:signal is rejected and never relayed"
      );

      // Oversized & non-object signal payloads rejected
      const nonObjErrPromise = onceEvent(clientA, "call:error");
      clientA.emit("call:signal", { callId, data: "not-an-object" });
      const nonObjErr = await nonObjErrPromise;
      assert(
        nonObjErr.code === "INVALID_SIGNAL",
        "Non-object call:signal data is rejected"
      );

      const hugeErrPromise = onceEvent(clientA, "call:error");
      clientA.emit("call:signal", {
        callId,
        data: { sdp: "x".repeat(17 * 1024) },
      });
      const hugeErr = await hugeErrPromise;
      assert(
        hugeErr.code === "SIGNAL_TOO_LARGE",
        "call:signal payload over 16 KB is rejected"
      );

      // Callee Tab 1 accepts -> caller receives call:accepted; Tab 2 receives call:handled
      const acceptedA = onceEvent(clientA, "call:accepted");
      const handledB2 = onceEvent(clientB2, "call:handled");
      let tab1ReceivedHandled = false;
      const b1HandledListener = () => {
        tab1ReceivedHandled = true;
      };
      clientB1.on("call:handled", b1HandledListener);

      clientB1.emit("call:accept", { callId });
      const [accPayload, handledPayload] = await Promise.all([acceptedA, handledB2]);
      await wait(40);
      clientB1.off("call:handled", b1HandledListener);

      assert(
        accPayload.callId === callId &&
          handledPayload.callId === callId &&
          !tab1ReceivedHandled,
        "Accept notifies caller with call:accepted and stops callee's other sockets with call:handled"
      );

      // Second accept from Tab 2 rejected (first accept wins)
      const secondAcceptErrPromise = onceEvent(clientB2, "call:error");
      clientB2.emit("call:accept", { callId });
      const secondAcceptErr = await secondAcceptErrPromise;
      assert(
        secondAcceptErr.code === "FORBIDDEN",
        "Second call:accept on already-active call is rejected"
      );

      // Signal relay between caller and callee while active
      const offerAtB = onceEvent(clientB1, "call:signal");
      clientA.emit("call:signal", {
        callId,
        data: { type: "offer", sdp: "v=0-offer" },
      });
      const relOffer = await offerAtB;
      assert(
        relOffer.callId === callId && relOffer.data?.sdp === "v=0-offer",
        "Valid offer call:signal relays to the other participant"
      );

      const iceAtA = onceEvent(clientA, "call:signal");
      clientB1.emit("call:signal", {
        callId,
        data: { candidate: "candidate:1 1 UDP 1234 1.2.3.4 5000 typ host" },
      });
      const relIce = await iceAtA;
      assert(
        relIce.callId === callId && Boolean(relIce.data?.candidate),
        "Valid ICE candidate call:signal relays back to caller"
      );

      // End call -> other participant gets reason:'hangup', busy state cleaned up
      const endedAtB = onceEvent(clientB1, "call:ended");
      clientA.emit("call:end", { callId });
      const endPayload = await endedAtB;
      assert(
        endPayload.callId === callId &&
          endPayload.reason === "hangup" &&
          callManager._state.activeCalls.size === 0 &&
          callManager._state.userActiveCall.size === 0,
        "call:end emits reason='hangup' to other participant and clears call/busy state"
      );
    }

    // 3. Reject & Cancel flows
    console.log("\nTEST 3: call:reject & call:cancel flows");
    {
      // Reject
      const incB = onceEvent(clientB1, "call:incoming");
      const ringA = onceEvent(clientA, "call:ringing");
      clientA.emit("call:invite", { toUserId: USER_B, mode: "audio" });
      const [, ring] = await Promise.all([incB, ringA]);

      const rejectedA = onceEvent(clientA, "call:rejected");
      const handledB2OnReject = onceEvent(clientB2, "call:handled");
      clientB1.emit("call:reject", { callId: ring.callId });
      const [rejPayload, handledReject] = await Promise.all([
        rejectedA,
        handledB2OnReject,
      ]);
      assert(
        rejPayload.callId === ring.callId &&
          handledReject.callId === ring.callId &&
          callManager._state.userActiveCall.size === 0,
        "call:reject ends call, emits call:rejected to caller, stops other callee tab, and clears busy"
      );

      // Cancel
      const incB2 = onceEvent(clientB1, "call:incoming");
      const ringA2 = onceEvent(clientA, "call:ringing");
      clientA.emit("call:invite", { toUserId: USER_B, mode: "audio" });
      const [, ring2] = await Promise.all([incB2, ringA2]);

      const cancelledB = onceEvent(clientB1, "call:cancelled");
      clientA.emit("call:cancel", { callId: ring2.callId });
      const cancelPayload = await cancelledB;
      assert(
        cancelPayload.callId === ring2.callId &&
          callManager._state.activeCalls.size === 0 &&
          callManager._state.userActiveCall.size === 0,
        "call:cancel while ringing emits call:cancelled to callee and cleans up state"
      );

      // Video call invite happy path -> call:incoming carries mode: "video"
      const incVideoB = onceEvent(clientB1, "call:incoming");
      const ringVideoA = onceEvent(clientA, "call:ringing");
      clientA.emit("call:invite", { toUserId: USER_B, mode: "video" });
      const [videoIncoming, videoRing] = await Promise.all([incVideoB, ringVideoA]);
      assert(
        videoIncoming.callId === videoRing.callId &&
          videoIncoming.mode === "video" &&
          callManager._state.activeCalls.get(videoRing.callId)?.mode === "video",
        "Video call:invite stores mode='video' and emits call:incoming with mode='video'"
      );
      const videoAccA = onceEvent(clientA, "call:accepted");
      clientB1.emit("call:accept", { callId: videoRing.callId });
      await videoAccA;
      const videoEndedB = onceEvent(clientB1, "call:ended");
      clientA.emit("call:end", { callId: videoRing.callId });
      const videoEndPayload = await videoEndedB;
      assert(
        videoEndPayload.callId === videoRing.callId &&
          videoEndPayload.reason === "hangup" &&
          callManager._state.activeCalls.size === 0 &&
          callManager._state.userActiveCall.size === 0,
        "Video call accept/end lifecycle completes and cleans up state"
      );
    }

    // 4. Multi-tab disconnect: closing Tab 1 keeps call alive; closing LAST socket ends with reason='disconnected'
    console.log("\nTEST 4: Last-socket disconnect during active call");
    {
      const incB = onceEvent(clientB1, "call:incoming");
      const ringA = onceEvent(clientA, "call:ringing");
      clientA.emit("call:invite", { toUserId: USER_B, mode: "audio" });
      const [, ring] = await Promise.all([incB, ringA]);

      const accA = onceEvent(clientA, "call:accepted");
      clientB1.emit("call:accept", { callId: ring.callId });
      await accA;

      let endedOnTab1Disconnect = false;
      const earlyEndListener = () => {
        endedOnTab1Disconnect = true;
      };
      clientA.on("call:ended", earlyEndListener);
      clientB2.disconnect();
      await wait(60);
      clientA.off("call:ended", earlyEndListener);

      assert(
        !endedOnTab1Disconnect && callManager._state.activeCalls.has(ring.callId),
        "Closing non-last socket (Tab 2) preserves active call"
      );

      const discEndA = onceEvent(clientA, "call:ended");
      clientB1.disconnect();
      const discPayload = await discEndA;
      assert(
        discPayload.callId === ring.callId &&
          discPayload.reason === "disconnected" &&
          callManager._state.activeCalls.size === 0 &&
          callManager._state.userActiveCall.size === 0,
        "Disconnecting participant's LAST socket ends call with reason='disconnected' and clears busy flags"
      );

      // Reconnect B1 for cleanliness or leave closed
    }

    // 5. Ring timeout (fake timers) & invite rate limit + expired entry cleanup
    console.log("\nTEST 5: Ring timeout (fake timers) & invite rate limit (10/min + cleanup)");
    {
      const emitted = [];
      const mockIo = {
        to(target) {
          return {
            emit(event, payload) {
              emitted.push({ target, event, payload });
            },
          };
        },
      };
      const sockMap = new Map([
        [USER_A, new Set(["sa"])],
        [USER_B, new Set(["sb"])],
      ]);
      let fakeNow = 1_000_000;
      const mgr = createCallManager(mockIo, sockMap, {
        areFriends: async () => true,
        cleanupIntervalMs: 0,
        now: () => fakeNow,
      });

      mock.timers.enable({ apis: ["setTimeout"] });
      try {
        const sockA = {
          id: "sa",
          userId: USER_A,
          user: USERS_MAP[USER_A],
          connected: true,
          listeners: new Map(),
          emittedSelf: [],
          on(ev, fn) {
            this.listeners.set(ev, fn);
          },
          emit(ev, payload) {
            this.emittedSelf.push({ ev, payload });
          },
        };
        mgr.attachSocketHandlers(sockA);

        await sockA.listeners.get("call:invite")({ toUserId: USER_B, mode: "audio" });
        const callId = sockA.emittedSelf.find((e) => e.ev === "call:ringing")?.payload?.callId;
        assert(
          Boolean(callId) && mgr._state.activeCalls.size === 1,
          "Fake-timer ring timeout test call created cleanly"
        );

        // Advance right before 30s -> still ringing
        mock.timers.tick(CALL_RING_TIMEOUT_MS - 1);
        assert(
          mgr._state.activeCalls.size === 1,
          "Call remains ringing just before 30s ringTimeoutMs"
        );

        // Cross 30s -> missed for both + busy cleared
        mock.timers.tick(1);
        const missedEvents = emitted.filter(
          (e) => e.event === "call:ended" && e.payload?.reason === "missed"
        );
        assert(
          missedEvents.length === 2 &&
            missedEvents.some((e) => e.target === USER_A) &&
            missedEvents.some((e) => e.target === USER_B) &&
            mgr._state.activeCalls.size === 0 &&
            mgr._state.userActiveCall.size === 0,
          "30s ring timeout emits call:ended reason='missed' to both users and cleans up timers/busy state"
        );
      } finally {
        mock.timers.reset();
        mgr.destroy();
      }

      // Invite rate limit: 10/min allowed, 11th blocked, expired entry pruned after window
      let rlClock = 5_000_000;
      const rlSockMap = new Map([[USER_A, new Set(["sa"])]]);
      const rlMgr = createCallManager(
        { to: () => ({ emit: () => {} }) },
        rlSockMap,
        {
          areFriends: async () => true,
          cleanupIntervalMs: 0,
          now: () => rlClock,
        }
      );
      const rlEvents = [];
      const rlSock = {
        id: "sa",
        userId: USER_A,
        connected: true,
        listeners: new Map(),
        on(ev, fn) {
          this.listeners.set(ev, fn);
        },
        emit(ev, payload) {
          rlEvents.push({ ev, payload });
        },
      };
      rlMgr.attachSocketHandlers(rlSock);

      // 10 invites hitting USER_OFFLINE reach offline without failing rate limit
      for (let i = 0; i < 10; i++) {
        await rlSock.listeners.get("call:invite")({
          toUserId: USER_OFFLINE,
          mode: "audio",
        });
      }
      const unavailCount = rlEvents.filter((e) => e.ev === "call:unavailable").length;

      // 11th invite within minute triggers RATE_LIMITED
      await rlSock.listeners.get("call:invite")({
        toUserId: USER_OFFLINE,
        mode: "audio",
      });
      const lastEv = rlEvents[rlEvents.length - 1];
      assert(
        unavailCount === 10 &&
          lastEv?.ev === "call:error" &&
          lastEv.payload?.code === "RATE_LIMITED",
        "call:invite permits 10 invites per minute and rejects #11 with RATE_LIMITED"
      );

      rlClock += 61_000;
      rlMgr.pruneExpiredRateLimits();
      assert(
        rlMgr._state.inviteAttempts.size === 0,
        "Expired call:invite rate-limit entries are pruned cleanly"
      );
      rlMgr.destroy();
    }

    // 7. endCallBetween on unfriend (ringing, active, no call, unrelated users, removeFriend)
    console.log("\nTEST 7: endCallBetween on unfriend (ringing, active, no call, unrelated users)");
    {
      const emitted = [];
      const mockIo = {
        to(target) {
          return {
            emit(event, payload) {
              emitted.push({ target, event, payload });
            },
          };
        },
      };
      const sockMap = new Map([
        [USER_A, new Set(["sa"])],
        [USER_B, new Set(["sb"])],
        [USER_C, new Set(["sc"])],
      ]);
      const mgr = createCallManager(mockIo, sockMap, {
        areFriends: async () => true,
        cleanupIntervalMs: 0,
      });

      function makeSock(id, userId) {
        const listeners = new Map();
        const selfEvents = [];
        return {
          id,
          userId,
          user: USERS_MAP[userId],
          connected: true,
          listeners,
          selfEvents,
          on(ev, fn) {
            listeners.set(ev, fn);
          },
          emit(ev, payload) {
            selfEvents.push({ ev, payload });
          },
        };
      }

      const sockA = makeSock("sa", USER_A);
      const sockB = makeSock("sb", USER_B);
      mgr.attachSocketHandlers(sockA);
      mgr.attachSocketHandlers(sockB);

      // 7a. Ringing call between A and B -> cleared + timer cancelled + reason='unfriended' to both
      mock.timers.enable({ apis: ["setTimeout"] });
      try {
        await sockA.listeners.get("call:invite")({ toUserId: USER_B, mode: "audio" });
        const ringCallId = sockA.selfEvents.find((e) => e.ev === "call:ringing")?.payload?.callId;
        emitted.length = 0;

        const endedId = mgr.endCallBetween(USER_A, USER_B, "unfriended");
        const endedForRinging = emitted.filter(
          (e) => e.event === "call:ended" && e.payload?.reason === "unfriended"
        );
        // Advance past 30s to prove ringTimer was cleared
        mock.timers.tick(CALL_RING_TIMEOUT_MS + 100);
        const missedAfterUnfriend = emitted.filter(
          (e) => e.event === "call:ended" && e.payload?.reason === "missed"
        );
        assert(
          endedId === ringCallId &&
            endedForRinging.length === 2 &&
            endedForRinging.some((e) => e.target === USER_A) &&
            endedForRinging.some((e) => e.target === USER_B) &&
            missedAfterUnfriend.length === 0 &&
            mgr._state.activeCalls.size === 0 &&
            mgr._state.userActiveCall.size === 0,
          "endCallBetween ends ringing call, emits reason='unfriended' to both, clears busy & ring timer"
        );
      } finally {
        mock.timers.reset();
      }

      // 7b. Active call between A and B (invoked in reverse order B, A)
      sockA.selfEvents.length = 0;
      await sockA.listeners.get("call:invite")({ toUserId: USER_B, mode: "audio" });
      const activeCallId = sockA.selfEvents.find((e) => e.ev === "call:ringing")?.payload?.callId;
      sockB.listeners.get("call:accept")({ callId: activeCallId });
      emitted.length = 0;

      const endedActiveId = mgr.endCallBetween(USER_B, USER_A, "unfriended");
      const endedForActive = emitted.filter(
        (e) => e.event === "call:ended" && e.payload?.reason === "unfriended"
      );
      assert(
        endedActiveId === activeCallId &&
          endedForActive.length === 2 &&
          endedForActive.some((e) => e.target === USER_A) &&
          endedForActive.some((e) => e.target === USER_B) &&
          mgr._state.activeCalls.size === 0 &&
          mgr._state.userActiveCall.size === 0,
        "endCallBetween ends active call for either argument order and emits reason='unfriended' to both"
      );

      // 7c. No call between A and B -> returns null and emits nothing
      emitted.length = 0;
      const noneRes = mgr.endCallBetween(USER_A, USER_B, "unfriended");
      assert(
        noneRes === null && emitted.length === 0,
        "endCallBetween is a no-op when no call exists between the two users"
      );

      // 7d. Unrelated users: A in call with C; unfriending B does NOT disturb A–C
      sockA.selfEvents.length = 0;
      await sockA.listeners.get("call:invite")({ toUserId: USER_C, mode: "audio" });
      const acCallId = sockA.selfEvents.find((e) => e.ev === "call:ringing")?.payload?.callId;
      emitted.length = 0;

      const unrelatedRes = mgr.endCallBetween(USER_A, USER_B, "unfriended");
      assert(
        unrelatedRes === null &&
          emitted.length === 0 &&
          mgr._state.activeCalls.has(acCallId) &&
          mgr._state.userActiveCall.get(USER_A) === acCallId &&
          mgr._state.userActiveCall.get(USER_C) === acCallId,
        "endCallBetween does NOT affect an unrelated call between A and C"
      );

      // 7e. removeFriend controller invokes endCallBetweenFn after DB update (and skips on 404)
      const order = [];
      const resOk = {
        statusCode: 200,
        body: null,
        status(c) {
          this.statusCode = c;
          return this;
        },
        json(b) {
          this.body = b;
          return this;
        },
      };
      await removeFriend(
        { user: { _id: USER_A }, params: { userId: USER_C }, headers: {} },
        resOk,
        {
          FriendshipModel: {
            findOneAndUpdate: async () => {
              order.push("db_removed");
              return { _id: "fr_1" };
            },
          },
          clearTypingPairFn: () => order.push("clear_typing"),
          endCallBetweenFn: (a, b, reason) => {
            order.push(`end_call:${reason}`);
            return mgr.endCallBetween(a, b, reason);
          },
          syncPresenceFn: async () => order.push("sync_presence"),
          getSocketIdsFn: () => [],
          ioServer: mockIo,
        }
      );
      assert(
        resOk.statusCode === 200 &&
          order[0] === "db_removed" &&
          order.includes("end_call:unfriended") &&
          !mgr._state.activeCalls.has(acCallId),
        "removeFriend calls endCallBetween('unfriended') after updating friendship and ends active A–C call"
      );

      let calledOn404 = false;
      const res404 = {
        statusCode: 200,
        status(c) {
          this.statusCode = c;
          return this;
        },
        json() {
          return this;
        },
      };
      await removeFriend(
        { user: { _id: USER_A }, params: { userId: USER_B }, headers: {} },
        res404,
        {
          FriendshipModel: { findOneAndUpdate: async () => null },
          endCallBetweenFn: () => {
            calledOn404 = true;
          },
        }
      );
      assert(
        res404.statusCode === 404 && !calledOn404,
        "removeFriend does NOT call endCallBetween when friendship is not found (404)"
      );

      mgr.destroy();
    }
  } finally {
    clientA?.disconnect();
    clientB1?.disconnect();
    clientB2?.disconnect();
    clientC?.disconnect();
    callManager.destroy();
    io.close();
    server.close();
  }

  // ---------------------------------------------------------------------------
  // PART 2: ICE Servers Service & POST /api/calls/ice-servers
  // ---------------------------------------------------------------------------
  console.log("\nTEST 6: Metered ICE servers service & POST /api/calls/ice-servers");
  {
    const warnings = [];
    const mockLogger = { warn: (msg) => warnings.push(msg) };

    // 6a. Missing env vars -> fallback Cloudflare STUN
    const missingSvc = createIceServersService({
      getConfig: () => ({ appName: "", apiKey: "" }),
      logger: mockLogger,
    });
    const missingResult = await missingSvc.getIceServers();
    assert(
      missingResult.length === 1 &&
        missingResult[0].urls === FALLBACK_ICE_SERVERS[0].urls,
      "Missing Metered env vars returns fallback STUN server"
    );

    // 6b. Configured Metered -> fetches exact URL & caches for 10 minutes
    const fetchedUrls = [];
    let svcClock = 10_000_000;
    const meteredPayload = [
      { urls: "stun:stun.metered.live:80" },
      { urls: "turn:a.metered.live:443", username: "u1", credential: "p1" },
    ];
    const configuredSvc = createIceServersService({
      getConfig: () => ({
        appName: "pulse-app",
        apiKey: "super_secret_metered_key_999",
      }),
      fetchImpl: async (url) => {
        fetchedUrls.push(url);
        return {
          ok: true,
          status: 200,
          json: async () => meteredPayload,
        };
      },
      now: () => svcClock,
      logger: mockLogger,
    });

    const ice1 = await configuredSvc.getIceServers();
    const ice2 = await configuredSvc.getIceServers();
    assert(
      fetchedUrls.length === 1 &&
        fetchedUrls[0] ===
          "https://pulse-app.metered.live/api/v1/turn/credentials?apiKey=super_secret_metered_key_999" &&
        ice1.length === 2 &&
        ice2.length === 2 &&
        ice2[1].username === "u1",
      "Configured Metered fetches credentials once and reuses in-memory cache within 10 min TTL"
    );

    // After 10 min TTL -> refetches
    svcClock += DEFAULT_ICE_CACHE_TTL_MS + 1;
    await configuredSvc.getIceServers();
    assert(
      fetchedUrls.length === 2,
      "Cache expires after 10 minutes and fetches fresh TURN credentials"
    );

    // 6c. Failing request & AbortController timeout -> fallback STUN and ZERO leaked apiKey in logs
    const secretKey = "metered_api_secret_do_not_log";
    const failWarnings = [];
    const failingSvc = createIceServersService({
      getConfig: () => ({ appName: "pulse-app", apiKey: secretKey }),
      fetchImpl: async () => {
        throw new Error(`Request to ?apiKey=${secretKey} failed 500`);
      },
      logger: { warn: (msg) => failWarnings.push(msg) },
    });
    const failRes = await failingSvc.getIceServers();
    assert(
      failRes[0].urls === FALLBACK_ICE_SERVERS[0].urls &&
        failWarnings.length === 1 &&
        !failWarnings[0].includes(secretKey),
      "Failing Metered request returns fallback STUN and redacts API key from warning logs"
    );

    // Timeout test using AbortSignal
    const timeoutWarnings = [];
    const timeoutSvc = createIceServersService({
      getConfig: () => ({ appName: "pulse-app", apiKey: secretKey }),
      timeoutMs: 25,
      fetchImpl: (_url, opts) =>
        new Promise((_resolve, reject) => {
          opts.signal.addEventListener("abort", () => {
            const abortErr = new Error("The operation was aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        }),
      logger: { warn: (msg) => timeoutWarnings.push(msg) },
    });
    const timedOutRes = await timeoutSvc.getIceServers();
    assert(
      timedOutRes[0].urls === FALLBACK_ICE_SERVERS[0].urls &&
        timeoutWarnings.some((w) => w.includes("timed out")) &&
        timeoutWarnings.every((w) => !w.includes(secretKey)),
      "Timed-out Metered request aborts around timeoutMs, returns fallback STUN, and omits secrets"
    );

    // 6d. Controller & 10/min rate limit verification
    const callLimiter = createRateLimiter({
      ...RATE_LIMITS.ICE_SERVERS,
      cleanupIntervalMs: 0,
    });
    const iceApp = express();
    iceApp.post(
      "/api/calls/ice-servers",
      (req, _res, next) => {
        req.user = { _id: USER_A };
        next();
      },
      callLimiter,
      (req, res) =>
        getIceServersController(req, res, {
          getIceServersFn: async () => meteredPayload,
        })
    );
    const iceServer = http.createServer(iceApp);
    await new Promise((r) => iceServer.listen(0, "127.0.0.1", r));
    const icePort = iceServer.address().port;

    try {
      const statuses = [];
      let lastBody = null;
      let lastRetryAfter = null;
      for (let i = 0; i < 11; i++) {
        const resp = await fetch(`http://127.0.0.1:${icePort}/api/calls/ice-servers`, {
          method: "POST",
        });
        statuses.push(resp.status);
        lastBody = await resp.json();
        lastRetryAfter = resp.headers.get("retry-after");
      }

      assert(
        statuses.slice(0, 10).every((s) => s === 200) &&
          statuses[10] === 429 &&
          Boolean(lastRetryAfter) &&
          Boolean(lastBody?.message),
        "POST /api/calls/ice-servers allows 10/min per user and returns 429 + Retry-After on #11"
      );

      // Verify call.route.js mounts protectRoute -> rateLimiter -> getIceServersController
      const { default: callRouter } = await import("../src/routes/call.route.js");
      const { protectRoute } = await import("../src/middleware/auth.middleware.js");
      const iceRouteLayer = callRouter.stack.find(
        (layer) => layer.route?.path === "/ice-servers" && layer.route?.methods?.post
      );
      assert(
        Boolean(iceRouteLayer) &&
          iceRouteLayer.route.stack.length === 3 &&
          iceRouteLayer.route.stack[0].handle === protectRoute &&
          iceRouteLayer.route.stack[2].handle === getIceServersController,
        "POST /api/calls/ice-servers mounts protectRoute before rate limiter and controller"
      );

      // Verify exact { iceServers: [...] } shape on controller
      let ctrlStatus = null;
      let ctrlJson = null;
      await getIceServersController(
        {},
        {
          status(code) {
            ctrlStatus = code;
            return this;
          },
          json(body) {
            ctrlJson = body;
            return this;
          },
        },
        { getIceServersFn: async () => meteredPayload }
      );
      assert(
        ctrlStatus === 200 &&
          Array.isArray(ctrlJson?.iceServers) &&
          ctrlJson.iceServers.length === 2,
        "getIceServersController returns HTTP 200 with { iceServers: [...] }"
      );
    } finally {
      iceServer.closeAllConnections?.();
      await new Promise((r) => iceServer.close(r));
    }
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
