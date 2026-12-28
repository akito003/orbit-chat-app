/**
 * Automated Backend Verification Suite for Message Actions (Delete, Reply):
 * - Schema fields: replyTo, deletedFor, deletedAt, DELETE_FOR_EVERYONE_WINDOW_MS (1h)
 * - DELETE /api/messages/:messageId?scope=me: either participant, hides only for requester, emits only to requester, returns updated lastMessage
 * - DELETE /api/messages/:messageId?scope=everyone: sender only, 1h limit, rejects call entries, deletes Cloudinary asset FIRST, keeps tombstone, emits message:deleted to both users
 * - Every read respects deletedFor: getMessages, pagination, getUsersForSidebar
 * - Sending accepts replyTo only from the same conversation (rejects cross-conversation / invalid / deletedFor sender)
 * - Read-time replyPreview shows "Message deleted" when original is tombstoned or hidden for viewer
 * - Rate limit config for DELETE_MESSAGE
 */

import {
  DELETE_FOR_EVERYONE_WINDOW_MS,
} from "../src/models/message.model.js";
import Message from "../src/models/message.model.js";
import { RATE_LIMITS } from "../src/config/rateLimits.config.js";
import {
  buildReplyPreview,
  deleteMessage,
  getMessages,
  getUsersForSidebar,
  sendMessage,
} from "../src/controllers/message.controller.js";

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const USER_C = "65000000000000000000000c";

const FIXED_NOW = Date.parse("2026-12-27T12:00:00.000Z");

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
  return {
    statusCode: 200,
    body: null,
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

function matchesFilter(doc, filter = {}) {
  if (!filter || Object.keys(filter).length === 0) return true;
  if (filter.$and && !filter.$and.every((sub) => matchesFilter(doc, sub))) return false;
  if (filter.$or && !filter.$or.some((sub) => matchesFilter(doc, sub))) return false;

  for (const [k, cond] of Object.entries(filter)) {
    if (k === "$and" || k === "$or") continue;
    if (k === "_id") {
      if (cond && typeof cond === "object" && cond.$in) {
        if (!cond.$in.some((v) => v.toString() === doc._id.toString())) return false;
      } else if (cond && typeof cond === "object" && cond.$lt) {
        if (doc._id.toString() >= cond.$lt.toString()) return false;
      } else if (cond && typeof cond === "object" && cond.$gt) {
        if (doc._id.toString() <= cond.$gt.toString()) return false;
      } else if (doc._id.toString() !== cond.toString()) {
        return false;
      }
      continue;
    }
    if (k === "deletedFor" && cond && typeof cond === "object" && cond.$ne) {
      const hidden = (doc.deletedFor || []).some((id) => id.toString() === cond.$ne.toString());
      if (hidden) return false;
      continue;
    }
    if (k === "senderId" || k === "receiverId") {
      if (doc[k]?.toString?.() !== cond?.toString?.()) return false;
      continue;
    }
    if (k === "createdAt" && cond && typeof cond === "object") {
      const t = new Date(doc.createdAt).getTime();
      if (cond.$lt && t >= new Date(cond.$lt).getTime()) return false;
      if (cond.$gt && t <= new Date(cond.$gt).getTime()) return false;
      continue;
    }
    if (doc[k] !== cond) return false;
  }
  return true;
}

function makeInMemoryMessageStore(initial = []) {
  const docs = initial.map((d) => ({ deletedFor: [], deletedAt: null, replyTo: null, ...d }));
  let seq = 100;

  const MessageModel = {
    findById: async (id) => docs.find((d) => d._id.toString() === id.toString()) || null,
    findOne: async (filter) => docs.find((d) => matchesFilter(d, filter)) || null,
    find: (filter) => {
      let matched = docs.filter((d) => matchesFilter(d, filter));
      const chain = {
        sort(spec) {
          matched = [...matched].sort((a, b) => {
            const tA = new Date(a.createdAt).getTime();
            const tB = new Date(b.createdAt).getTime();
            if (spec.createdAt === -1) return tB - tA;
            return tA - tB;
          });
          return chain;
        },
        limit(n) {
          matched = matched.slice(0, n);
          return chain;
        },
        select() {
          return chain;
        },
        then(resolve, reject) {
          return Promise.resolve(matched).then(resolve, reject);
        },
      };
      return chain;
    },
    updateOne: async (filter, update) => {
      const doc = docs.find((d) => matchesFilter(d, filter));
      if (!doc) return { modifiedCount: 0 };
      if (update.$addToSet?.deletedFor) {
        const val = update.$addToSet.deletedFor.toString();
        if (!doc.deletedFor.some((x) => x.toString() === val)) {
          doc.deletedFor.push(val);
        }
      }
      if (update.$set) Object.assign(doc, update.$set);
      if (update.$unset) {
        for (const key of Object.keys(update.$unset)) {
          delete doc[key];
        }
      }
      return { modifiedCount: 1 };
    },
    aggregate: async (pipeline) => {
      const matchStage = pipeline.find((s) => s.$match)?.$match || {};
      const matched = docs
        .filter((d) => matchesFilter(d, matchStage))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const byPeer = new Map();
      const myId = matchStage.$or?.[0]?.senderId?.toString();
      for (const m of matched) {
        const peer = m.senderId.toString() === myId ? m.receiverId.toString() : m.senderId.toString();
        if (!byPeer.has(peer)) {
          byPeer.set(peer, { _id: peer, lastMessage: { ...m } });
        }
      }
      return Array.from(byPeer.values());
    },
    _docs: docs,
  };

  const createMessageDoc = (data) => {
    const obj = {
      _id: `660000000000000000000${String(seq++).padStart(3, "0")}`,
      createdAt: new Date(FIXED_NOW),
      deletedFor: [],
      deletedAt: null,
      replyTo: null,
      ...data,
      save: async () => {
        docs.push(obj);
        return obj;
      },
      toObject: () => ({ ...obj }),
    };
    return obj;
  };

  return { docs, MessageModel, createMessageDoc };
}

async function runTests() {
  console.log("=================================================");
  console.log("   ORBIT: MESSAGE ACTIONS BACKEND SUITE");
  console.log("=================================================\n");

  // 1. Schema fields & rate limit config
  console.log("TEST 1: Schema fields, 1h constant & rate limit config");
  {
    assert(
      DELETE_FOR_EVERYONE_WINDOW_MS === 60 * 60 * 1000 &&
        Boolean(Message.schema.paths.replyTo) &&
        Boolean(Message.schema.paths.deletedFor) &&
        Boolean(Message.schema.paths.deletedAt) &&
        Boolean(RATE_LIMITS.DELETE_MESSAGE),
      "Message schema exposes replyTo, deletedFor, deletedAt, 1h window constant, and DELETE_MESSAGE limit"
    );
  }

  // 2. Delete for me (either participant, hidden only for requester, sidebar respects deletedFor)
  console.log("\nTEST 2: DELETE ?scope=me permissions, visibility & sidebar");
  {
    const m1 = { _id: "660000000000000000000001", senderId: USER_A, receiverId: USER_B, text: "first", createdAt: new Date(FIXED_NOW - 10_000) };
    const m2 = { _id: "660000000000000000000002", senderId: USER_A, receiverId: USER_B, text: "second", createdAt: new Date(FIXED_NOW - 5_000) };
    const store = makeInMemoryMessageStore([m1, m2]);
    const ioServer = makeMockIo();

    // Non-participant rejected
    const strangerRes = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_C }, params: { messageId: m2._id }, query: { scope: "me" } },
      strangerRes,
      { MessageModel: store.MessageModel, ioServer, now: () => FIXED_NOW }
    );
    assert(strangerRes.statusCode === 403 && ioServer.emissions.length === 0, "Non-participant delete rejected with 403");

    // Bad scope / invalid ID
    const badScope = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_A }, params: { messageId: m2._id }, query: { scope: "all" } },
      badScope,
      { MessageModel: store.MessageModel, ioServer }
    );
    assert(badScope.statusCode === 400, "Invalid scope returns 400");

    // Recipient hides m2 for self only
    const delMeRes = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_B }, params: { messageId: m2._id }, query: { scope: "me" } },
      delMeRes,
      { MessageModel: store.MessageModel, ioServer, now: () => FIXED_NOW }
    );
    assert(
      delMeRes.statusCode === 200 &&
        delMeRes.body.lastMessage?._id === m1._id &&
        ioServer.emissions.length === 1 &&
        ioServer.emissions[0].room === USER_B &&
        ioServer.emissions[0].event === "message:deleted",
      "scope=me hides message for requester only, emits to requester room, and returns new lastMessage"
    );

    // History for B excludes m2; history for A still shows m2
    const histB = makeMockRes();
    await getMessages(
      { user: { _id: USER_B }, params: { id: USER_A }, query: {} },
      histB,
      { MessageModel: store.MessageModel, canReadConversation: async () => ({ allowed: true }) }
    );
    const histA = makeMockRes();
    await getMessages(
      { user: { _id: USER_A }, params: { id: USER_B }, query: {} },
      histA,
      { MessageModel: store.MessageModel, canReadConversation: async () => ({ allowed: true }) }
    );
    assert(
      histB.body.messages.length === 1 &&
        histB.body.messages[0]._id === m1._id &&
        histA.body.messages.length === 2,
      "getMessages excludes deletedFor messages for requester while keeping them for the other user"
    );

    // Sidebar for B shows m1 (not m2)
    const sidebarB = makeMockRes();
    await getUsersForSidebar(
      { user: { _id: USER_B } },
      sidebarB,
      {
        MessageModel: store.MessageModel,
        UserModel: { find: () => ({ select: async () => [{ _id: USER_A, fullName: "Alice" }] }) },
        getFriendIds: async () => new Set([USER_A]),
        now: () => FIXED_NOW,
      }
    );
    assert(
      sidebarB.body[0]?.lastMessage?._id === m1._id,
      "getUsersForSidebar skips messages deleted for the viewer"
    );
  }

  // 3. Delete for everyone (sender only, 1h limit, no call entries, Cloudinary asset deleted first, tombstone + emit to both)
  console.log("\nTEST 3: DELETE ?scope=everyone permissions, time limit, call guard & asset deletion");
  {
    const recentImg = {
      _id: "660000000000000000000011",
      senderId: USER_A,
      receiverId: USER_B,
      text: "secret photo",
      image: "https://res.cloudinary.com/t/msg_u11.png",
      uploadId: "u11",
      createdAt: new Date(FIXED_NOW - 10 * 60_000),
    };
    const oldMsg = {
      _id: "660000000000000000000012",
      senderId: USER_A,
      receiverId: USER_B,
      text: "too old",
      createdAt: new Date(FIXED_NOW - DELETE_FOR_EVERYONE_WINDOW_MS - 1000),
    };
    const callMsg = {
      _id: "660000000000000000000013",
      senderId: USER_A,
      receiverId: USER_B,
      type: "call",
      call: { mode: "audio", status: "completed", durationSeconds: 45 },
      createdAt: new Date(FIXED_NOW - 10_000),
    };
    const store = makeInMemoryMessageStore([recentImg, oldMsg, callMsg]);
    const ioServer = makeMockIo();
    const destroyed = [];
    const cleanedUploads = [];
    const fakeCloud = {
      uploader: {
        destroy: async (publicId, opts) => {
          destroyed.push({ publicId, opts });
          return { result: "ok" };
        },
      },
    };
    const fakeUploads = {
      findOne: async ({ uploadId }) =>
        uploadId === "u11" ? { _id: "mu_11", uploadId: "u11", publicId: "msg_u11", resourceType: "image" } : null,
      updateOne: async (filter, update) => {
        cleanedUploads.push({ filter, update });
      },
    };

    // Receiver cannot delete for everyone
    const recvRes = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_B }, params: { messageId: recentImg._id }, query: { scope: "everyone" } },
      recvRes,
      { MessageModel: store.MessageModel, MediaUploadModel: fakeUploads, cloudinaryClient: fakeCloud, ioServer, now: () => FIXED_NOW }
    );
    assert(recvRes.statusCode === 403, "Recipient cannot delete for everyone (403)");

    // Expired >1h rejected
    const oldRes = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_A }, params: { messageId: oldMsg._id }, query: { scope: "everyone" } },
      oldRes,
      { MessageModel: store.MessageModel, MediaUploadModel: fakeUploads, cloudinaryClient: fakeCloud, ioServer, now: () => FIXED_NOW }
    );
    assert(oldRes.statusCode === 403, "Delete for everyone after 1h window is rejected (403)");

    // Call history entry rejected
    const callRes = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_A }, params: { messageId: callMsg._id }, query: { scope: "everyone" } },
      callRes,
      { MessageModel: store.MessageModel, MediaUploadModel: fakeUploads, cloudinaryClient: fakeCloud, ioServer, now: () => FIXED_NOW }
    );
    assert(callRes.statusCode === 400, "Call history entries cannot be deleted for everyone (400)");

    // Cloudinary failure keeps message intact
    const failRes = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_A }, params: { messageId: recentImg._id }, query: { scope: "everyone" } },
      failRes,
      {
        MessageModel: store.MessageModel,
        MediaUploadModel: fakeUploads,
        cloudinaryClient: { uploader: { destroy: async () => ({ result: "error" }) } },
        ioServer,
        now: () => FIXED_NOW,
      }
    );
    assert(
      failRes.statusCode === 500 && !store.docs[0].deletedAt && store.docs[0].text === "secret photo",
      "Cloudinary destroy failure aborts delete-for-everyone without clearing message"
    );

    // Success deletes asset, marks upload cleaned, clears text/media, keeps tombstone, emits to both
    const okRes = makeMockRes();
    await deleteMessage(
      { user: { _id: USER_A }, params: { messageId: recentImg._id }, query: { scope: "everyone" } },
      okRes,
      { MessageModel: store.MessageModel, MediaUploadModel: fakeUploads, cloudinaryClient: fakeCloud, ioServer, now: () => FIXED_NOW }
    );
    const rooms = ioServer.emissions.map((e) => e.room).sort();
    assert(
      okRes.statusCode === 200 &&
        destroyed.some((d) => d.publicId === "msg_u11" && d.opts.resource_type === "image") &&
        cleanedUploads.length === 1 &&
        store.docs[0].text === "" &&
        !("image" in store.docs[0]) &&
        !("uploadId" in store.docs[0]) &&
        Boolean(store.docs[0].deletedAt) &&
        rooms.join(",") === [USER_A, USER_B].sort().join(",") &&
        ioServer.emissions.every((e) => e.event === "message:deleted" && e.payload.scope === "everyone"),
      "scope=everyone deletes Cloudinary asset, clears text/media, keeps tombstone, emits to both users"
    );
  }

  // 4. Reply validation & read-time preview
  console.log("\nTEST 4: replyTo validation (cross-conversation rejected) & read-time preview");
  {
    const convABMsg = {
      _id: "660000000000000000000021",
      senderId: USER_B,
      receiverId: USER_A,
      text: "Original AB message",
      createdAt: new Date(FIXED_NOW - 20_000),
    };
    const convACMsg = {
      _id: "660000000000000000000022",
      senderId: USER_C,
      receiverId: USER_A,
      text: "Secret AC message",
      createdAt: new Date(FIXED_NOW - 15_000),
    };
    const deletedOrig = {
      _id: "660000000000000000000023",
      senderId: USER_B,
      receiverId: USER_A,
      text: "",
      deletedAt: new Date(FIXED_NOW - 5_000),
      createdAt: new Date(FIXED_NOW - 12_000),
    };
    const store = makeInMemoryMessageStore([convABMsg, convACMsg, deletedOrig]);
    const ioServer = makeMockIo();

    // Cross-conversation reply rejected
    const crossRes = makeMockRes();
    await sendMessage(
      { user: { _id: USER_A }, params: { id: USER_B }, body: { text: "Sneaky reply", replyTo: convACMsg._id } },
      crossRes,
      {
        MessageModel: store.MessageModel,
        createMessageDoc: store.createMessageDoc,
        areFriends: async () => true,
        getSocketIdsFn: () => [],
        ioServer,
      }
    );
    assert(crossRes.statusCode === 400, "Cross-conversation replyTo is rejected with 400");

    // Same-conversation reply succeeds with preview
    const okReply = makeMockRes();
    await sendMessage(
      { user: { _id: USER_A }, params: { id: USER_B }, body: { text: "Replying here", replyTo: convABMsg._id } },
      okReply,
      {
        MessageModel: store.MessageModel,
        createMessageDoc: store.createMessageDoc,
        areFriends: async () => true,
        getSocketIdsFn: () => [],
        ioServer,
      }
    );
    assert(
      okReply.statusCode === 201 &&
        okReply.body.replyTo === convABMsg._id &&
        okReply.body.replyPreview?.text === "Original AB message",
      "Same-conversation reply saves replyTo and returns computed replyPreview"
    );

    // Reply pointing to deleted message computes "Message deleted" at read time
    const deletedReply = {
      _id: "660000000000000000000024",
      senderId: USER_A,
      receiverId: USER_B,
      text: "Following up",
      replyTo: deletedOrig._id,
      createdAt: new Date(FIXED_NOW - 1_000),
    };
    store.docs.push(deletedReply);

    const hist = makeMockRes();
    await getMessages(
      { user: { _id: USER_A }, params: { id: USER_B }, query: {} },
      hist,
      { MessageModel: store.MessageModel, canReadConversation: async () => ({ allowed: true }) }
    );
    const hydrated = hist.body.messages.find((m) => m._id === deletedReply._id);
    assert(
      hydrated?.replyPreview?.deleted === true &&
        hydrated?.replyPreview?.text === "Message deleted",
      "Read-time replyPreview shows 'Message deleted' when original is deleted"
    );

    // Helper checks media preview fallback
    const imgPreview = buildReplyPreview(
      { _id: "x", senderId: USER_A, image: "https://ex/a.png", text: "" },
      USER_B
    );
    assert(
      imgPreview.mediaType === "image" && imgPreview.deleted === false,
      "buildReplyPreview reports mediaType='image' for image-only messages"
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
