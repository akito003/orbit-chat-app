/**
 * Automated Verification Suite for Voice Call History Messages (Backend):
 * - Message schema validation (type: "text" | "call", call subdocument, callId index)
 * - callManager records exactly one call message per callId for completed, missed,
 *   rejected, cancelled, active disconnect, and active unfriend outcomes
 * - Does not record busy, offline, not_friends, self-call, or invalid-mode attempts
 * - Emits newMessage to both caller and callee rooms
 * - Idempotency (in-memory guard + Mongo duplicate-key 11000 handling)
 * - Call messages flow cleanly through getMessages pagination and getUsersForSidebar
 */

import mongoose from "mongoose";
import { mock } from "node:test";
import Message from "../src/models/message.model.js";
import { createCallManager, CALL_RING_TIMEOUT_MS } from "../src/lib/callManager.js";
import {
  getMessages,
  getUsersForSidebar,
} from "../src/controllers/message.controller.js";

const CALLER = "65000000000000000000000a";
const CALLEE = "65000000000000000000000b";
const OFFLINE = "65000000000000000000000d";
const STRANGER = "65000000000000000000000e";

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

function makeSocket(id, userId, fullName = "User") {
  const listeners = new Map();
  const selfEvents = [];
  return {
    id,
    userId,
    user: { _id: userId, fullName, profilePic: "" },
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

function makeMockIo() {
  const emitted = [];
  return {
    emitted,
    to(target) {
      return {
        emit(event, payload) {
          emitted.push({ target, event, payload });
        },
      };
    },
  };
}

function makeMockRes() {
  return {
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
}

async function flushMicrotasks() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: CALL HISTORY BACKEND TEST SUITE");
  console.log("=================================================\n");

  const callerOid = new mongoose.Types.ObjectId(CALLER);
  const calleeOid = new mongoose.Types.ObjectId(CALLEE);

  async function getValidationError(doc) {
    try {
      await doc.validate();
      return null;
    } catch (err) {
      return err;
    }
  }

  // 1. Message schema validation
  console.log("TEST 1: Message schema validation for call messages");
  {
    const textMsg = new Message({
      senderId: callerOid,
      receiverId: calleeOid,
      text: "Normal text",
    });
    assert(
      textMsg.type === "text" &&
        textMsg.call === undefined &&
        (await getValidationError(textMsg)) === null,
      "Normal message defaults type to 'text' with no call metadata"
    );

    const callMsg = new Message({
      senderId: callerOid,
      receiverId: calleeOid,
      type: "call",
      callId: "call_schema_1",
      call: { mode: "audio", status: "completed", durationSeconds: 151 },
      receiptsTracked: false,
    });
    assert(
      (await getValidationError(callMsg)) === null &&
        callMsg.text === undefined &&
        callMsg.image === undefined &&
        callMsg.video === undefined,
      "Audio call message validates cleanly without text, image, or video"
    );

    const videoCallMsg = new Message({
      senderId: callerOid,
      receiverId: calleeOid,
      type: "call",
      callId: "call_schema_video_1",
      call: { mode: "video", status: "completed", durationSeconds: 42 },
      receiptsTracked: false,
    });
    assert(
      (await getValidationError(videoCallMsg)) === null &&
        videoCallMsg.call.mode === "video",
      "Video call message validates cleanly with mode='video'"
    );

    const badModeMsg = new Message({
      senderId: callerOid,
      receiverId: calleeOid,
      type: "call",
      call: { mode: "screenshare", status: "missed", durationSeconds: 0 },
    });
    assert(
      Boolean(await getValidationError(badModeMsg)),
      "Invalid call.mode enum value fails validation"
    );

    const missingCallMeta = new Message({
      senderId: callerOid,
      receiverId: calleeOid,
      type: "call",
    });
    assert(
      Boolean((await getValidationError(missingCallMeta))?.errors?.call),
      "type='call' without call metadata fails validation"
    );

    const badStatus = new Message({
      senderId: callerOid,
      receiverId: calleeOid,
      type: "call",
      call: { mode: "audio", status: "unknown_status", durationSeconds: 0 },
    });
    assert(
      Boolean(await getValidationError(badStatus)),
      "Invalid call.status enum value fails validation"
    );

    const callOnText = new Message({
      senderId: callerOid,
      receiverId: calleeOid,
      type: "text",
      text: "Oops",
      call: { mode: "audio", status: "missed", durationSeconds: 0 },
    });
    assert(
      Boolean((await getValidationError(callOnText))?.errors?.call),
      "Normal text message rejects call metadata"
    );

    const callIdIndexes = Message.schema.indexes().filter(([fields]) => fields.callId === 1);
    assert(
      callIdIndexes.length === 1 &&
        callIdIndexes[0][1]?.unique === true &&
        callIdIndexes[0][1]?.sparse === true,
      "Unique sparse index on callId exists exactly once"
    );
  }

  // 2. Outcome recording in createCallManager
  console.log("\nTEST 2: callManager records every call outcome accurately");
  {
    const savedDocs = [];
    const mockIo = makeMockIo();
    const sockMap = new Map([
      [CALLER, new Set(["sa"])],
      [CALLEE, new Set(["sb"])],
    ]);
    let clock = 1_000_000;
    let seq = 0;

    const FakeMessageModel = {
      async create(data) {
        if (savedDocs.some((d) => d.callId === data.callId)) {
          const dupErr = new Error("Duplicate callId");
          dupErr.code = 11000;
          throw dupErr;
        }
        const doc = {
          _id: new mongoose.Types.ObjectId().toString(),
          ...data,
          createdAt: new Date(clock).toISOString(),
        };
        savedDocs.push(doc);
        return doc;
      },
    };

    const mgr = createCallManager(mockIo, sockMap, {
      areFriends: async (a, b) => a !== STRANGER && b !== STRANGER,
      cleanupIntervalMs: 0,
      now: () => clock,
      generateCallId: () => `hist_${++seq}`,
      MessageModel: FakeMessageModel,
    });

    const sockA = makeSocket("sa", CALLER, "Alice");
    const sockB = makeSocket("sb", CALLEE, "Bob");
    mgr.attachSocketHandlers(sockA);
    mgr.attachSocketHandlers(sockB);

    // 2a. Completed call (accepted, lasts 151.4s -> 151s)
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
    const c1 = sockA.selfEvents.at(-1).payload.callId;
    clock += 4_000;
    sockB.listeners.get("call:accept")({ callId: c1 });
    clock += 151_400;
    mockIo.emitted.length = 0;
    sockA.listeners.get("call:end")({ callId: c1 });
    await flushMicrotasks();

    const doc1 = savedDocs.find((d) => d.callId === c1);
    const emits1 = mockIo.emitted.filter((e) => e.event === "newMessage");
    assert(
      doc1 &&
        doc1.type === "call" &&
        doc1.senderId === CALLER &&
        doc1.receiverId === CALLEE &&
        doc1.receiptsTracked === false &&
        doc1.call.mode === "audio" &&
        doc1.call.status === "completed" &&
        doc1.call.durationSeconds === 151 &&
        emits1.length === 2 &&
        emits1.some((e) => e.target === CALLER) &&
        emits1.some((e) => e.target === CALLEE),
      "Completed call saves duration from accept time and emits newMessage to both users"
    );

    // 2b. Rejected call
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
    const c2 = sockA.selfEvents.at(-1).payload.callId;
    mockIo.emitted.length = 0;
    sockB.listeners.get("call:reject")({ callId: c2 });
    await flushMicrotasks();
    const doc2 = savedDocs.find((d) => d.callId === c2);
    assert(
      doc2?.call.status === "rejected" &&
        doc2?.call.durationSeconds === 0 &&
        mockIo.emitted.filter((e) => e.event === "newMessage").length === 2,
      "Rejected call records status='rejected' with duration 0 and emits to both"
    );

    // 2c. Cancelled call
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
    const c3 = sockA.selfEvents.at(-1).payload.callId;
    mockIo.emitted.length = 0;
    sockA.listeners.get("call:cancel")({ callId: c3 });
    await flushMicrotasks();
    const doc3 = savedDocs.find((d) => d.callId === c3);
    assert(
      doc3?.call.status === "cancelled" &&
        doc3?.call.durationSeconds === 0 &&
        mockIo.emitted.filter((e) => e.event === "newMessage").length === 2,
      "Cancelled call records status='cancelled' with duration 0 and emits to both"
    );

    // 2d. Missed call (ring timeout)
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
      const c4 = sockA.selfEvents.at(-1).payload.callId;
      mockIo.emitted.length = 0;
      mock.timers.tick(CALL_RING_TIMEOUT_MS);
      await flushMicrotasks();
      const doc4 = savedDocs.find((d) => d.callId === c4);
      assert(
        doc4?.call.status === "missed" &&
          doc4?.call.durationSeconds === 0 &&
          mockIo.emitted.filter((e) => e.event === "newMessage").length === 2,
        "Ring timeout records status='missed' and emits newMessage to both"
      );
    } finally {
      mock.timers.reset();
    }

    // 2e. Active call ended by disconnect -> status='completed' with duration
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
    const c5 = sockA.selfEvents.at(-1).payload.callId;
    sockB.listeners.get("call:accept")({ callId: c5 });
    clock += 22_000;
    mgr.handleUserLastDisconnect(CALLEE);
    await flushMicrotasks();
    const doc5 = savedDocs.find((d) => d.callId === c5);
    assert(
      doc5?.call.status === "completed" && doc5?.call.durationSeconds === 22,
      "Active call ended by disconnect records status='completed' with duration"
    );

    // 2f. Active call ended by unfriend -> status='completed' with duration
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
    const c6 = sockA.selfEvents.at(-1).payload.callId;
    sockB.listeners.get("call:accept")({ callId: c6 });
    clock += 45_000;
    mgr.endCallBetween(CALLER, CALLEE, "unfriended");
    await flushMicrotasks();
    const doc6 = savedDocs.find((d) => d.callId === c6);
    assert(
      doc6?.call.status === "completed" && doc6?.call.durationSeconds === 45,
      "Active call ended by unfriend records status='completed' with duration"
    );

    // 2g. Busy, offline, not_friends, self-call, invalid mode do NOT create call messages
    const countBefore = savedDocs.length;
    await sockA.listeners.get("call:invite")({ toUserId: OFFLINE, mode: "audio" });
    await sockA.listeners.get("call:invite")({ toUserId: STRANGER, mode: "audio" });
    await sockA.listeners.get("call:invite")({ toUserId: CALLER, mode: "audio" });
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "screenshare" });
    // Busy attempt
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
    const activeBusyId = sockA.selfEvents.at(-1).payload.callId;
    await sockA.listeners.get("call:invite")({ toUserId: OFFLINE, mode: "audio" });
    await flushMicrotasks();
    assert(
      savedDocs.length === countBefore,
      "Offline, not_friends, self-call, invalid mode, and busy attempts create zero call messages"
    );

    // 2h. Idempotency: duplicate end attempts record only once
    mockIo.emitted.length = 0;
    sockA.listeners.get("call:end")({ callId: activeBusyId });
    sockB.listeners.get("call:end")({ callId: activeBusyId });
    mgr.endCallBetween(CALLER, CALLEE, "unfriended");
    await flushMicrotasks();
    assert(
      savedDocs.filter((d) => d.callId === activeBusyId).length === 1 &&
        mockIo.emitted.filter((e) => e.event === "newMessage").length === 2,
      "Idempotency: multiple ending triggers produce exactly one call message and one emit pair"
    );

    // 2i. DB duplicate-key (11000) does not throw or emit duplicate newMessage
    const dupIo = makeMockIo();
    const dupMgr = createCallManager(dupIo, sockMap, {
      areFriends: async () => true,
      cleanupIntervalMs: 0,
      generateCallId: () => c1, // already exists in savedDocs
      MessageModel: FakeMessageModel,
    });
    const dupSockA = makeSocket("sa", CALLER, "Alice");
    dupMgr.attachSocketHandlers(dupSockA);
    await dupSockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "audio" });
    dupSockA.listeners.get("call:cancel")({ callId: c1 });
    await flushMicrotasks();
    assert(
      dupIo.emitted.filter((e) => e.event === "newMessage").length === 0,
      "Mongo duplicate-key error (11000) prevents duplicate newMessage emit"
    );
    dupMgr.destroy();

    // Advance past the 1-minute invite rate-limit window before video history tests
    clock += 61_000;

    // 2j. Video call history saves mode: "video" for completed, missed, rejected, cancelled
    // Completed video call
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "video" });
    const vCompletedId = sockA.selfEvents.at(-1).payload.callId;
    clock += 2_000;
    sockB.listeners.get("call:accept")({ callId: vCompletedId });
    clock += 65_000;
    sockA.listeners.get("call:end")({ callId: vCompletedId });
    await flushMicrotasks();

    // Rejected video call
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "video" });
    const vRejectedId = sockA.selfEvents.at(-1).payload.callId;
    sockB.listeners.get("call:reject")({ callId: vRejectedId });
    await flushMicrotasks();

    // Cancelled video call
    await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "video" });
    const vCancelledId = sockA.selfEvents.at(-1).payload.callId;
    sockA.listeners.get("call:cancel")({ callId: vCancelledId });
    await flushMicrotasks();

    // Missed video call (ring timeout)
    let vMissedId = null;
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      await sockA.listeners.get("call:invite")({ toUserId: CALLEE, mode: "video" });
      vMissedId = sockA.selfEvents.at(-1).payload.callId;
      mock.timers.tick(CALL_RING_TIMEOUT_MS);
      await flushMicrotasks();
    } finally {
      mock.timers.reset();
    }

    const vCompleted = savedDocs.find((d) => d.callId === vCompletedId);
    const vRejected = savedDocs.find((d) => d.callId === vRejectedId);
    const vCancelled = savedDocs.find((d) => d.callId === vCancelledId);
    const vMissed = savedDocs.find((d) => d.callId === vMissedId);
    assert(
      vCompleted?.call.mode === "video" &&
        vCompleted?.call.status === "completed" &&
        vCompleted?.call.durationSeconds === 65 &&
        vRejected?.call.mode === "video" &&
        vRejected?.call.status === "rejected" &&
        vCancelled?.call.mode === "video" &&
        vCancelled?.call.status === "cancelled" &&
        vMissed?.call.mode === "video" &&
        vMissed?.call.status === "missed",
      "Video call history records mode='video' for completed, missed, rejected, and cancelled outcomes"
    );

    mgr.destroy();
  }

  // 3. Pagination & sidebar lastMessage include call messages
  console.log("\nTEST 3: getMessages pagination & getUsersForSidebar include call messages");
  {
    const id1 = new mongoose.Types.ObjectId("690000000000000000000001");
    const id2 = new mongoose.Types.ObjectId("690000000000000000000002");
    const id3 = new mongoose.Types.ObjectId("690000000000000000000003");
    const stored = [
      {
        _id: id1,
        senderId: callerOid,
        receiverId: calleeOid,
        type: "text",
        text: "Hey",
        createdAt: new Date("2026-12-23T01:00:00.000Z"),
      },
      {
        _id: id2,
        senderId: callerOid,
        receiverId: calleeOid,
        type: "call",
        call: { mode: "audio", status: "completed", durationSeconds: 95 },
        receiptsTracked: false,
        createdAt: new Date("2026-12-23T01:05:00.000Z"),
      },
      {
        _id: id3,
        senderId: callerOid,
        receiverId: calleeOid,
        type: "call",
        call: { mode: "audio", status: "missed", durationSeconds: 0 },
        receiptsTracked: false,
        createdAt: new Date("2026-12-23T01:10:00.000Z"),
      },
    ];

    const FakeQueryModel = {
      async findOne(filter) {
        return stored.find((m) => m._id.toString() === filter._id?.toString()) || null;
      },
      find(filter) {
        let rows = [...stored];
        const conds = filter?.$and || [];
        for (const cond of conds) {
          if (cond.$or?.some((o) => o.createdAt?.$lt)) {
            const target = cond.$or.find((o) => o.createdAt?.$lt).createdAt.$lt;
            rows = rows.filter((r) => r.createdAt.getTime() < target.getTime());
          }
        }
        return {
          sort(spec) {
            rows.sort((a, b) =>
              spec.createdAt === -1
                ? b.createdAt.getTime() - a.createdAt.getTime()
                : a.createdAt.getTime() - b.createdAt.getTime()
            );
            return this;
          },
          limit(n) {
            return Promise.resolve(rows.slice(0, n));
          },
        };
      },
      async aggregate() {
        return [{ _id: calleeOid, lastMessage: stored[2] }];
      },
    };

    const res1 = makeMockRes();
    await getMessages(
      { params: { id: CALLEE }, user: { _id: callerOid }, query: { limit: "2" } },
      res1,
      {
        MessageModel: FakeQueryModel,
        canReadConversation: async () => ({ allowed: true }),
      }
    );
    assert(
      res1.statusCode === 200 &&
        res1.body.messages.length === 2 &&
        res1.body.hasMore === true &&
        res1.body.messages[0].type === "call" &&
        res1.body.messages[0].call.status === "completed" &&
        res1.body.messages[1].call.status === "missed",
      "getMessages returns call messages in chronological order with hasMore/nextCursor"
    );

    const res2 = makeMockRes();
    await getMessages(
      {
        params: { id: CALLEE },
        user: { _id: callerOid },
        query: { limit: "2", before: res1.body.nextCursor },
      },
      res2,
      {
        MessageModel: FakeQueryModel,
        canReadConversation: async () => ({ allowed: true }),
      }
    );
    assert(
      res2.statusCode === 200 &&
        res2.body.messages.length === 1 &&
        res2.body.hasMore === false &&
        res2.body.messages[0].text === "Hey",
      "Cursor pagination with before=<callMessageId> returns older text messages cleanly"
    );

    const sidebarRes = makeMockRes();
    await getUsersForSidebar(
      { user: { _id: callerOid } },
      sidebarRes,
      {
        MessageModel: FakeQueryModel,
        UserModel: {
          find: () => ({
            select: async () => [{ _id: calleeOid, fullName: "Bob", profilePic: "" }],
          }),
        },
      }
    );
    assert(
      sidebarRes.statusCode === 200 &&
        sidebarRes.body[0]?.lastMessage?.type === "call" &&
        sidebarRes.body[0]?.lastMessage?.call?.status === "missed",
      "getUsersForSidebar surfaces call message as lastMessage with call metadata"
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
