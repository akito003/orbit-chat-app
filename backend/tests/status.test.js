/**
 * Automated Backend Verification Suite for Friend-Visible Status:
 * - Validation: emoji-only, text-only, both, empty, max lengths, single emoji, control chars, durations, utcOffsetMinutes
 * - Duration math: 1h, 4h, today (with UTC offsets), 24h
 * - Visibility: serializeStatus, getFriends, discoverUsers, getUsersForSidebar (incl. removed friend), searchUsers
 * - Realtime Socket.IO: status:update emitted to self room + accepted friends' rooms only (never non-friends)
 * - Rate limit: 20 updates/hour per user (429 + Retry-After on 21st)
 * - Cleanup: cleanupExpiredStatuses unsets expired statuses inside existing scheduler
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  ALLOWED_STATUS_DURATIONS,
  cleanupExpiredStatuses,
  serializeStatus,
  validateStatusPayload,
} from "../src/lib/status.js";
import { clearStatus, setStatus } from "../src/controllers/status.controller.js";
import { discoverUsers, getFriends } from "../src/controllers/friend.controller.js";
import { getUsersForSidebar, searchUsers } from "../src/controllers/message.controller.js";
import { createRateLimiter } from "../src/middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../src/config/rateLimits.config.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const USER_C = "65000000000000000000000c";
const USER_D = "65000000000000000000000d";

const FIXED_NOW = Date.parse("2026-12-26T10:00:00.000Z");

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

function makeMockRes() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader(key, val) {
      headers[key.toLowerCase()] = val;
    },
    set(key, val) {
      headers[key.toLowerCase()] = val;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function makeMockIo() {
  const emissions = [];
  return {
    emissions,
    to(room) {
      return {
        emit(event, payload) {
          emissions.push({ room, event, payload });
        },
      };
    },
  };
}

async function runTests() {
  console.log("=================================================");
  console.log("   ORBIT: FRIEND-VISIBLE STATUS BACKEND SUITE");
  console.log("=================================================\n");

  // 1. Payload validation
  console.log("TEST 1: Status payload validation");
  {
    assert(
      ALLOWED_STATUS_DURATIONS.size === 4 &&
        ALLOWED_STATUS_DURATIONS.has("1h") &&
        ALLOWED_STATUS_DURATIONS.has("4h") &&
        ALLOWED_STATUS_DURATIONS.has("today") &&
        ALLOWED_STATUS_DURATIONS.has("24h"),
      "Allowed durations are 1h, 4h, today, and 24h"
    );

    const emojiOnly = validateStatusPayload({ emoji: "🚀", duration: "1h" }, { now: FIXED_NOW });
    const textOnly = validateStatusPayload({ text: "  Deep work  ", duration: "4h" }, { now: FIXED_NOW });
    const both = validateStatusPayload({ emoji: "☕", text: "Coffee break", duration: "24h" }, { now: FIXED_NOW });
    const zwjEmoji = validateStatusPayload({ emoji: "👨‍💻", duration: "1h" }, { now: FIXED_NOW });

    assert(
      emojiOnly.valid &&
        emojiOnly.status.emoji === "🚀" &&
        emojiOnly.status.text === "" &&
        textOnly.valid &&
        textOnly.status.text === "Deep work" &&
        both.valid &&
        zwjEmoji.valid,
      "Accepts emoji-only, trimmed text-only, both, and single ZWJ emoji"
    );

    const empty = validateStatusPayload({ emoji: "  ", text: "   ", duration: "1h" }, { now: FIXED_NOW });
    const longText = validateStatusPayload({ text: "a".repeat(41), duration: "1h" }, { now: FIXED_NOW });
    const longEmoji = validateStatusPayload({ emoji: "👨‍👩‍👧‍👦".repeat(2), duration: "1h" }, { now: FIXED_NOW });
    const notEmoji = validateStatusPayload({ emoji: "hi", duration: "1h" }, { now: FIXED_NOW });
    const twoEmoji = validateStatusPayload({ emoji: "😀😎", duration: "1h" }, { now: FIXED_NOW });
    const ctrlEmoji = validateStatusPayload({ emoji: "🚀\u0007", duration: "1h" }, { now: FIXED_NOW });
    const ctrlText = validateStatusPayload({ text: "hello\nworld", duration: "1h" }, { now: FIXED_NOW });
    const badDuration = validateStatusPayload({ emoji: "🚀", duration: "7d" }, { now: FIXED_NOW });
    const badOffsetHigh = validateStatusPayload({ emoji: "🚀", duration: "today", utcOffsetMinutes: 900 }, { now: FIXED_NOW });
    const badOffsetFloat = validateStatusPayload({ emoji: "🚀", duration: "today", utcOffsetMinutes: 330.5 }, { now: FIXED_NOW });
    const badOffsetStr = validateStatusPayload({ emoji: "🚀", duration: "today", utcOffsetMinutes: "330" }, { now: FIXED_NOW });

    assert(
      !empty.valid &&
        !longText.valid &&
        !longEmoji.valid &&
        !notEmoji.valid &&
        !twoEmoji.valid &&
        !ctrlEmoji.valid &&
        !ctrlText.valid &&
        !badDuration.valid &&
        !badOffsetHigh.valid &&
        !badOffsetFloat.valid &&
        !badOffsetStr.valid,
      "Rejects empty, >40 text, >8 emoji, non-emoji, multi-emoji, control chars, bad duration, and invalid utcOffsetMinutes"
    );
  }

  // 2. Duration calculations (1h, 4h, today with offsets, 24h)
  console.log("\nTEST 2: Duration expiration calculations");
  {
    const d1h = validateStatusPayload({ emoji: "⚡", duration: "1h" }, { now: FIXED_NOW });
    const d4h = validateStatusPayload({ emoji: "⚡", duration: "4h" }, { now: FIXED_NOW });
    const d24h = validateStatusPayload({ emoji: "⚡", duration: "24h" }, { now: FIXED_NOW });
    // FIXED_NOW is 2026-12-26T10:00:00Z = 2026-12-26T15:30:00+05:30 (end of day = 18:29:59.999Z)
    const dTodayIst = validateStatusPayload(
      { emoji: "⚡", duration: "today", utcOffsetMinutes: 330 },
      { now: FIXED_NOW }
    );
    // FIXED_NOW in UTC-5 = 2026-12-26T05:00:00-05:00 (end of day = 2026-12-27T04:59:59.999Z)
    const dTodayEst = validateStatusPayload(
      { emoji: "⚡", duration: "today", utcOffsetMinutes: -300 },
      { now: FIXED_NOW }
    );

    assert(
      d1h.status.expiresAt.getTime() === FIXED_NOW + 3600_000 &&
        d4h.status.expiresAt.getTime() === FIXED_NOW + 4 * 3600_000 &&
        d24h.status.expiresAt.getTime() === FIXED_NOW + 24 * 3600_000 &&
        dTodayIst.status.expiresAt.toISOString() === "2026-12-26T18:29:59.999Z" &&
        dTodayEst.status.expiresAt.toISOString() === "2026-12-27T04:59:59.999Z",
      "Computes exact expiresAt for 1h, 4h, 24h, and today across UTC offsets"
    );
  }

  // 3. serializeStatus visibility & expiry
  console.log("\nTEST 3: serializeStatus helper (visibility & expiry)");
  {
    const active = {
      emoji: "🎧",
      text: "Listening",
      expiresAt: new Date(FIXED_NOW + 60_000),
      updatedAt: new Date(FIXED_NOW),
    };
    const expired = {
      emoji: "💤",
      text: "Asleep",
      expiresAt: new Date(FIXED_NOW - 1000),
      updatedAt: new Date(FIXED_NOW - 60_000),
    };

    assert(
      serializeStatus(active, { isFriend: true, now: FIXED_NOW })?.emoji === "🎧" &&
        serializeStatus(active, { isSelf: true, now: FIXED_NOW })?.text === "Listening" &&
        serializeStatus(active, { isFriend: false, isSelf: false, now: FIXED_NOW }) === null &&
        serializeStatus(expired, { isFriend: true, now: FIXED_NOW }) === null &&
        serializeStatus(expired, { isSelf: true, now: FIXED_NOW }) === null &&
        serializeStatus(null, { isFriend: true, now: FIXED_NOW }) === null,
      "serializeStatus exposes active status only to owner or accepted friends and hides expired statuses"
    );
  }

  // 4. PUT /api/status & DELETE /api/status + Socket.IO emission targets
  console.log("\nTEST 4: setStatus / clearStatus persistence & Socket.IO room targets");
  {
    const storedUsers = new Map([[USER_A, { _id: USER_A, fullName: "Alice", status: null }]]);
    const UserModel = {
      findByIdAndUpdate: async (id, update) => {
        const u = storedUsers.get(id.toString());
        if (!u) return null;
        if (update.$set?.status) u.status = update.$set.status;
        if (update.$unset && "status" in update.$unset) u.status = null;
        return { ...u };
      },
    };
    const ioServer = makeMockIo();
    const deps = {
      UserModel,
      getFriendIdsFn: async () => new Set([USER_B, USER_C]),
      ioServer,
      now: () => FIXED_NOW,
    };

    // Invalid returns 400 with no emissions
    const badRes = makeMockRes();
    await setStatus({ user: { _id: USER_A }, body: { text: "" } }, badRes, deps);
    assert(badRes.statusCode === 400 && ioServer.emissions.length === 0, "Invalid PUT /api/status returns 400 and emits nothing");

    // Valid PUT emits to self + accepted friends only (not USER_D)
    const putRes = makeMockRes();
    await setStatus(
      { user: { _id: USER_A }, body: { emoji: "🔥", text: "Shipping", duration: "1h" } },
      putRes,
      deps
    );
    const putRooms = ioServer.emissions.map((e) => e.room).sort();
    assert(
      putRes.statusCode === 200 &&
        putRes.body?.status?.emoji === "🔥" &&
        putRes.body?.status?.text === "Shipping" &&
        putRooms.join(",") === [USER_A, USER_B, USER_C].sort().join(",") &&
        ioServer.emissions.every((e) => e.event === "status:update" && e.payload.userId === USER_A && e.payload.status.emoji === "🔥"),
      "PUT /api/status persists status and emits status:update to self + accepted friends only"
    );

    // DELETE emits status: null to self + accepted friends only
    ioServer.emissions.length = 0;
    const delRes = makeMockRes();
    await clearStatus({ user: { _id: USER_A } }, delRes, deps);
    const delRooms = ioServer.emissions.map((e) => e.room).sort();
    assert(
      delRes.statusCode === 200 &&
        delRes.body?.status === null &&
        storedUsers.get(USER_A).status === null &&
        delRooms.join(",") === [USER_A, USER_B, USER_C].sort().join(",") &&
        ioServer.emissions.every((e) => e.event === "status:update" && e.payload.userId === USER_A && e.payload.status === null),
      "DELETE /api/status clears status and emits status:update { status: null } to self + accepted friends only"
    );
  }

  // 5. Friend-only visibility across getFriends, discoverUsers, getUsersForSidebar (incl. removed friend), searchUsers
  console.log("\nTEST 5: Friends-only visibility across user endpoints");
  {
    const activeStatus = {
      emoji: "🚀",
      text: "Building",
      expiresAt: new Date(FIXED_NOW + 3600_000),
      updatedAt: new Date(FIXED_NOW),
    };
    const expiredStatus = {
      emoji: "😴",
      text: "Old",
      expiresAt: new Date(FIXED_NOW - 5000),
      updatedAt: new Date(FIXED_NOW - 7200_000),
    };
    const usersData = [
      { _id: USER_B, fullName: "Bob Friend", profilePic: "", status: activeStatus },
      { _id: USER_C, fullName: "Cara Removed", profilePic: "", status: activeStatus },
      { _id: USER_D, fullName: "Dan Expired", profilePic: "", status: expiredStatus },
    ];
    const UserModel = {
      find: () => ({
        select() {
          return this;
        },
        limit() {
          return this;
        },
        then(resolve, reject) {
          return Promise.resolve(usersData).then(resolve, reject);
        },
      }),
    };
    const FriendshipModel = {
      find: async () => [
        { _id: "fr1", requester: USER_A, recipient: USER_B, status: "accepted" },
        { _id: "fr2", requester: USER_A, recipient: USER_C, status: "removed" },
        { _id: "fr3", requester: USER_A, recipient: USER_D, status: "accepted" },
      ],
    };

    // getFriends
    const friendsRes = makeMockRes();
    await getFriends(
      { user: { _id: USER_A } },
      friendsRes,
      {
        UserModel: {
          find: () => ({
            select: async () => [usersData[0], usersData[2]],
          }),
        },
        FriendshipModel: {
          find: async () => [
            { _id: "fr1", requester: USER_A, recipient: USER_B, status: "accepted" },
            { _id: "fr3", requester: USER_A, recipient: USER_D, status: "accepted" },
          ],
        },
        isUserOnlineFn: () => true,
        now: () => FIXED_NOW,
      }
    );
    const bobFriend = friendsRes.body.find((u) => u._id === USER_B);
    const danFriend = friendsRes.body.find((u) => u._id === USER_D);
    assert(
      bobFriend?.status?.emoji === "🚀" && danFriend?.status === null,
      "getFriends returns active status for accepted friend and null for expired status"
    );

    // discoverUsers (friends only)
    const discoverRes = makeMockRes();
    await discoverUsers(
      { user: { _id: USER_A }, query: { q: "" } },
      discoverRes,
      { UserModel, FriendshipModel, isUserOnlineFn: () => true, now: () => FIXED_NOW }
    );
    const bobDisc = discoverRes.body.find((u) => u._id === USER_B);
    const caraDisc = discoverRes.body.find((u) => u._id === USER_C);
    const danDisc = discoverRes.body.find((u) => u._id === USER_D);
    assert(
      bobDisc?.status?.text === "Building" && caraDisc?.status === null && danDisc?.status === null,
      "discoverUsers exposes status only for accepted friends with non-expired status"
    );

    // getUsersForSidebar (removed friend with message history must NOT see status)
    const sidebarRes = makeMockRes();
    await getUsersForSidebar(
      { user: { _id: USER_A } },
      sidebarRes,
      {
        UserModel: {
          find: () => ({
            select: async () => [usersData[0], usersData[1]],
          }),
        },
        MessageModel: {
          aggregate: async () => [
            { _id: USER_B, lastMessage: { text: "hi", createdAt: new Date(FIXED_NOW) } },
            { _id: USER_C, lastMessage: { text: "old", createdAt: new Date(FIXED_NOW - 1000) } },
          ],
        },
        getFriendIds: async () => new Set([USER_B]),
        now: () => FIXED_NOW,
      }
    );
    const bobSide = sidebarRes.body.find((u) => u._id === USER_B);
    const caraSide = sidebarRes.body.find((u) => u._id === USER_C);
    assert(
      bobSide?.status?.emoji === "🚀" && caraSide?.status === null,
      "getUsersForSidebar hides status from removed friend even with conversation history"
    );

    // searchUsers (accepted friends only)
    const searchRes = makeMockRes();
    await searchUsers(
      { user: { _id: USER_A }, query: { query: "Bob" } },
      searchRes,
      {
        UserModel: {
          find: () => ({
            select() {
              return this;
            },
            limit: async () => [usersData[0]],
          }),
        },
        getFriendIds: async () => new Set([USER_B]),
        now: () => FIXED_NOW,
      }
    );
    assert(
      searchRes.body[0]?.status?.emoji === "🚀",
      "searchUsers includes serialized status for accepted friends"
    );
  }

  // 6. Rate limiter (20/hour per user)
  console.log("\nTEST 6: UPDATE_STATUS rate limit (20 per hour per user)");
  {
    assert(
      RATE_LIMITS.UPDATE_STATUS.max === 20 &&
        RATE_LIMITS.UPDATE_STATUS.windowMs === 60 * 60 * 1000,
      "RATE_LIMITS.UPDATE_STATUS configured to 20 per hour"
    );

    const limiter = createRateLimiter({
      ...RATE_LIMITS.UPDATE_STATUS,
      cleanupIntervalMs: 0,
    });
    let allowedCount = 0;
    let blockedStatus = null;
    let retryAfter = null;

    for (let i = 0; i < 21; i++) {
      const req = { user: { _id: USER_A }, ip: "127.0.0.1" };
      const res = makeMockRes();
      let calledNext = false;
      limiter(req, res, () => {
        calledNext = true;
        allowedCount++;
      });
      if (!calledNext) {
        blockedStatus = res.statusCode;
        retryAfter = res.headers["retry-after"];
      }
    }
    limiter.stopCleanup?.();

    assert(
      allowedCount === 20 && blockedStatus === 429 && retryAfter !== null,
      "Rate limiter allows 20 updates and returns 429 with Retry-After on the 21st"
    );
  }

  // 7. Cleanup helper & integration inside existing mediaCleanup scheduler
  console.log("\nTEST 7: Expired status cleanup inside existing scheduler");
  {
    let capturedCall = null;
    const result = await cleanupExpiredStatuses({
      UserModel: {
        updateMany: async (filter, update) => {
          capturedCall = { filter, update };
          return { modifiedCount: 3 };
        },
      },
      now: () => FIXED_NOW,
    });

    const schedulerSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/services/mediaCleanup.service.js"),
      "utf8"
    );
    assert(
      result.clearedCount === 3 &&
        capturedCall?.filter?.["status.expiresAt"]?.$lte?.getTime() === FIXED_NOW &&
        capturedCall?.update?.$unset?.status === "" &&
        schedulerSrc.includes("cleanupExpiredStatuses()"),
      "cleanupExpiredStatuses atomically unsets expired statuses and runs inside startMediaCleanupScheduler"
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
