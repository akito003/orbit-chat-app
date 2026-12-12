/**
 * Automated Verification Suite for Message Cursor Pagination, Indexes, Sidebar Aggregation,
 * and AiConversation History/Context Caps.
 */

import Message from "../src/models/message.model.js";
import { getMessages, getUsersForSidebar } from "../src/controllers/message.controller.js";
import {
  AI_CONTEXT_MESSAGES,
  chatWithAi,
  MAX_STORED_AI_MESSAGES,
} from "../src/controllers/ai.controller.js";

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const USER_C = "65000000000000000000000c";

function makeMsgId(n) {
  return `69000000000000000000${n.toString(16).padStart(4, "0")}`;
}

function matchCond(doc, cond = {}) {
  for (const [k, v] of Object.entries(cond)) {
    if (k === "$or") {
      if (!v.some((branch) => matchCond(doc, branch))) return false;
      continue;
    }
    if (k === "$and") {
      if (!v.every((branch) => matchCond(doc, branch))) return false;
      continue;
    }
    if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
      if (v.$lt !== undefined) {
        const cmp =
          v.$lt instanceof Date || doc[k] instanceof Date
            ? new Date(doc[k]).getTime() < new Date(v.$lt).getTime()
            : doc[k]?.toString() < v.$lt?.toString();
        if (!cmp) return false;
      }
      if (v.$gt !== undefined) {
        const cmp =
          v.$gt instanceof Date || doc[k] instanceof Date
            ? new Date(doc[k]).getTime() > new Date(v.$gt).getTime()
            : doc[k]?.toString() > v.$gt?.toString();
        if (!cmp) return false;
      }
      if (v.$in !== undefined) {
        const allowed = v.$in.map((x) => x?.toString());
        if (!allowed.includes(doc[k]?.toString())) return false;
      }
      continue;
    }
    if (v instanceof Date) {
      if (new Date(doc[k]).getTime() !== v.getTime()) return false;
      continue;
    }
    if (doc[k]?.toString() !== v?.toString()) return false;
  }
  return true;
}

function createInMemoryEnv(seedMessages = []) {
  const messages = seedMessages.map((m) => ({ ...m }));
  const capturedPipelines = [];

  const MessageModel = {
    find: (query = {}) => {
      let sortSpec = { createdAt: 1, _id: 1 };
      let limitNum = null;
      const exec = async () => {
        const list = messages.filter((m) => matchCond(m, query));
        const dirTime = sortSpec.createdAt || 1;
        const dirId = sortSpec._id || dirTime;
        list.sort((a, b) => {
          const dt = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
          if (dt !== 0) return dirTime * dt;
          if (a._id.toString() < b._id.toString()) return -1 * dirId;
          if (a._id.toString() > b._id.toString()) return 1 * dirId;
          return 0;
        });
        return limitNum !== null ? list.slice(0, limitNum) : list;
      };
      const chain = {
        sort: (s) => {
          sortSpec = s;
          return chain;
        },
        limit: (n) => {
          limitNum = n;
          return chain;
        },
        then: (res, rej) => exec().then(res, rej),
      };
      return chain;
    },
    findOne: async (query = {}) => messages.find((m) => matchCond(m, query)) || null,
    aggregate: async (pipeline) => {
      capturedPipelines.push(pipeline);
      const matchOr = pipeline[0]?.$match?.$or || [];
      const myId = matchOr[0]?.senderId?.toString();
      const myMsgs = messages
        .filter((m) => m.senderId.toString() === myId || m.receiverId.toString() === myId)
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      const grouped = new Map();
      for (const m of myMsgs) {
        const peer = m.senderId.toString() === myId ? m.receiverId : m.senderId;
        const key = peer.toString();
        if (!grouped.has(key)) {
          grouped.set(key, { _id: peer, lastMessage: m });
        }
      }
      const rows = Array.from(grouped.values()).sort(
        (a, b) => new Date(b.lastMessage.createdAt) - new Date(a.lastMessage.createdAt)
      );
      const limitStage = pipeline.find((s) => s.$limit !== undefined);
      return limitStage ? rows.slice(0, limitStage.$limit) : rows;
    },
  };

  const UserModel = {
    find: (query = {}) => {
      const ids = (query._id?.$in || []).map((x) => x.toString());
      const rows = ids.map((id) => ({
        _id: id,
        fullName: `User ${id.slice(-1)}`,
        profilePic: "",
        toObject() {
          return { _id: this._id, fullName: this.fullName, profilePic: this.profilePic };
        },
      }));
      return {
        select: () => rows,
      };
    },
  };

  return { MessageModel, UserModel, capturedPipelines };
}

async function invoke(handler, req, deps) {
  let statusCode = 200;
  let body = null;
  const res = {
    status(c) {
      statusCode = c;
      return this;
    },
    json(b) {
      body = b;
      return this;
    },
  };
  await handler(req, res, deps);
  return { status: statusCode, body };
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: MESSAGE PAGINATION & AI CAP SUITE");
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

  // 1. Message model compound indexes
  {
    const indexes = Message.schema.indexes().map(([fields]) => JSON.stringify(fields));
    assert(
      indexes.includes(JSON.stringify({ senderId: 1, receiverId: 1, createdAt: -1 })),
      "1. Message schema defines { senderId: 1, receiverId: 1, createdAt: -1 } index"
    );
    assert(
      indexes.includes(JSON.stringify({ receiverId: 1, senderId: 1, createdAt: -1 })),
      "1. Message schema defines { receiverId: 1, senderId: 1, createdAt: -1 } index"
    );
  }

  // Build 45 messages between A & B (including 2 sharing exact timestamp for tie-breaker) + 1 unrelated A<->C msg
  const baseMs = new Date("2026-12-01T10:00:00.000Z").getTime();
  const seed = [];
  for (let i = 1; i <= 45; i++) {
    // Give messages 20 and 21 the exact same timestamp to test _id tie-breaking
    const tsOffset = i === 21 ? 20 * 1000 : i * 1000;
    seed.push({
      _id: makeMsgId(i),
      senderId: i % 2 === 0 ? USER_B : USER_A,
      receiverId: i % 2 === 0 ? USER_A : USER_B,
      text: `Msg ${i}`,
      createdAt: new Date(baseMs + tsOffset),
    });
  }
  const FOREIGN_MSG_ID = makeMsgId(999);
  seed.push({
    _id: FOREIGN_MSG_ID,
    senderId: USER_A,
    receiverId: USER_C,
    text: "Private A<->C",
    createdAt: new Date(baseMs + 50000),
  });

  const { MessageModel, UserModel, capturedPipelines } = createInMemoryEnv(seed);
  const allowAB = async (me, peer) => ({
    allowed:
      (me === USER_A && peer === USER_B) || (me === USER_B && peer === USER_A),
  });

  // 2. Default limit (30), ascending output, hasMore, nextCursor
  {
    const res = await invoke(
      getMessages,
      { user: { _id: USER_A }, params: { id: USER_B }, query: {} },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(res.status === 200, "2. Initial default request returns HTTP 200");
    assert(
      res.body.messages.length === 30 &&
        res.body.messages[0]._id === makeMsgId(16) &&
        res.body.messages[29]._id === makeMsgId(45),
      "2. Default limit returns latest 30 messages sorted ascending (oldest->newest)"
    );
    assert(
      res.body.hasMore === true && res.body.nextCursor === makeMsgId(16),
      "2. Returns hasMore=true and nextCursor pointing to oldest returned message"
    );

    // 3. before cursor (by message _id) fetches remaining 15 with hasMore=false
    const olderRes = await invoke(
      getMessages,
      { user: { _id: USER_A }, params: { id: USER_B }, query: { before: res.body.nextCursor } },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(
      olderRes.status === 200 &&
        olderRes.body.messages.length === 15 &&
        olderRes.body.messages[0]._id === makeMsgId(1) &&
        olderRes.body.messages[14]._id === makeMsgId(15) &&
        olderRes.body.hasMore === false &&
        olderRes.body.nextCursor === null,
      "3. before=_id cursor returns remaining older 15 messages cleanly with hasMore=false, nextCursor=null"
    );
  }

  // 4. Tie-breaking on equal timestamps with before cursor & custom limit
  {
    const tieRes = await invoke(
      getMessages,
      { user: { _id: USER_A }, params: { id: USER_B }, query: { before: makeMsgId(21), limit: "2" } },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(
      tieRes.status === 200 &&
        tieRes.body.messages.length === 2 &&
        tieRes.body.messages[0]._id === makeMsgId(19) &&
        tieRes.body.messages[1]._id === makeMsgId(20) &&
        tieRes.body.hasMore === true,
      "4. Same-millisecond timestamps break ties cleanly via _id without skipping Msg 20"
    );
  }

  // 5. before cursor by ISO date
  {
    const cutoffIso = new Date(baseMs + 5 * 1000).toISOString(); // strictly before Msg 5 -> Msgs 1..4
    const isoRes = await invoke(
      getMessages,
      { user: { _id: USER_A }, params: { id: USER_B }, query: { before: cutoffIso, limit: "10" } },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(
      isoRes.status === 200 &&
        isoRes.body.messages.length === 4 &&
        isoRes.body.messages[0]._id === makeMsgId(1) &&
        isoRes.body.messages[3]._id === makeMsgId(4) &&
        isoRes.body.hasMore === false,
      "5. before=<ISO date> cursor returns older messages ascending"
    );
  }

  // 6. after cursor by _id and ISO date (reconnect backfill)
  {
    const afterIdRes = await invoke(
      getMessages,
      { user: { _id: USER_A }, params: { id: USER_B }, query: { after: makeMsgId(42), limit: "2" } },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(
      afterIdRes.status === 200 &&
        afterIdRes.body.messages.length === 2 &&
        afterIdRes.body.messages[0]._id === makeMsgId(43) &&
        afterIdRes.body.messages[1]._id === makeMsgId(44) &&
        afterIdRes.body.hasMore === true &&
        afterIdRes.body.nextCursor === makeMsgId(44),
      "6. after=_id cursor returns newer messages ascending with nextCursor=newest returned ID"
    );

    const afterFinal = await invoke(
      getMessages,
      {
        user: { _id: USER_A },
        params: { id: USER_B },
        query: { after: afterIdRes.body.nextCursor, limit: "10" },
      },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(
      afterFinal.status === 200 &&
        afterFinal.body.messages.length === 1 &&
        afterFinal.body.messages[0]._id === makeMsgId(45) &&
        afterFinal.body.hasMore === false &&
        afterFinal.body.nextCursor === null,
      "6. Subsequent after cursor reaches latest message with hasMore=false"
    );

    const afterIso = await invoke(
      getMessages,
      {
        user: { _id: USER_A },
        params: { id: USER_B },
        query: { after: new Date(baseMs + 43 * 1000).toISOString(), limit: "10" },
      },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(
      afterIso.status === 200 &&
        afterIso.body.messages.length === 2 &&
        afterIso.body.messages[0]._id === makeMsgId(44) &&
        afterIso.body.messages[1]._id === makeMsgId(45),
      "6. after=<ISO date> cursor returns strictly newer messages ascending"
    );
  }

  // 7. Max limit (100) allowed; bad params return 400
  {
    const maxOk = await invoke(
      getMessages,
      { user: { _id: USER_A }, params: { id: USER_B }, query: { limit: "100" } },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(maxOk.status === 200 && maxOk.body.messages.length === 45, "7. limit=100 is accepted");

    const badCases = [
      { limit: "0" },
      { limit: "-5" },
      { limit: "101" },
      { limit: "abc" },
      { limit: "10.5" },
      { before: "" },
      { after: "not-a-valid-cursor" },
      { before: "12345" },
      { before: makeMsgId(10), after: makeMsgId(11) },
      { before: FOREIGN_MSG_ID }, // valid ObjectId belonging to another conversation!
    ];
    let all400 = true;
    for (const q of badCases) {
      const badRes = await invoke(
        getMessages,
        { user: { _id: USER_A }, params: { id: USER_B }, query: q },
        { MessageModel, canReadConversation: allowAB }
      );
      if (badRes.status !== 400) {
        all400 = false;
        console.error("Expected 400 for query:", q, "got:", badRes.status, badRes.body);
      }
    }
    assert(all400, "7. All invalid limits, malformed/conflicting/foreign cursors return 400");
  }

  // 8. Unauthorized access still returns 403
  {
    const unauth = await invoke(
      getMessages,
      { user: { _id: USER_C }, params: { id: USER_B }, query: { limit: "30" } },
      { MessageModel, canReadConversation: allowAB }
    );
    assert(unauth.status === 403, "8. Unauthorized user still rejected with 403");
  }

  // 9. getUsersForSidebar aggregation uses indexed $match.$or and bounds output with $sort + $limit
  {
    const sidebar = await invoke(
      getUsersForSidebar,
      { user: { _id: USER_A } },
      { MessageModel, UserModel }
    );
    const pipeline = capturedPipelines[0] || [];
    const hasMatchOr =
      pipeline[0]?.$match?.$or?.[0]?.senderId === USER_A &&
      pipeline[0]?.$match?.$or?.[1]?.receiverId === USER_A;
    const hasSort = pipeline[1]?.$sort?.createdAt === -1;
    const hasGroup = Boolean(pipeline[2]?.$group);
    const hasPostSort = pipeline[3]?.$sort?.["lastMessage.createdAt"] === -1;
    const hasLimit = typeof pipeline[4]?.$limit === "number" && pipeline[4].$limit > 0;
    assert(
      sidebar.status === 200 &&
        sidebar.body.length === 2 &&
        hasMatchOr &&
        hasSort &&
        hasGroup &&
        hasPostSort &&
        hasLimit,
      "9. getUsersForSidebar uses indexed $match.$or + $sort/$group + post-$group $sort/$limit"
    );
  }

  // 10. AiConversation caps stored array at 100 and context sent to Gemini at 20 while preserving response shape
  {
    assert(
      MAX_STORED_AI_MESSAGES === 100 && AI_CONTEXT_MESSAGES === 20,
      "10. AI controller enforces 100-message storage cap and 20-message context cap"
    );

    const existingMsgs = [];
    for (let i = 1; i <= 100; i++) {
      existingMsgs.push({
        _id: `ai_${i}`,
        role: i % 2 === 1 ? "user" : "assistant",
        content: `Turn ${i}`,
        createdAt: new Date(baseMs + i * 1000),
      });
    }

    const storedDoc = { userId: USER_A, messages: existingMsgs };
    let receivedHistoryToGemini = null;

    const AiConversationModel = {
      findOne: async () => storedDoc,
      findOneAndUpdate: async (_filter, update) => {
        const { $each, $slice } = update.$push.messages;
        const tagged = $each.map((item, idx) => ({
          _id: `ai_new_${idx}`,
          ...item,
        }));
        storedDoc.messages = [...storedDoc.messages, ...tagged].slice($slice);
        return storedDoc;
      },
    };

    const res = await invoke(
      chatWithAi,
      { user: { _id: USER_A }, body: { message: "Latest question 101" } },
      {
        AiConversationModel,
        isConfigured: () => true,
        generateReply: async (history, prompt) => {
          receivedHistoryToGemini = history;
          return { reply: `Reply to: ${prompt}`, modelUsed: "gemini-3.8-flash" };
        },
      }
    );

    assert(
      receivedHistoryToGemini.length === 20 &&
        receivedHistoryToGemini[0].content === "Turn 81" &&
        receivedHistoryToGemini[19].content === "Turn 100",
      "10. Gemini receives only the most recent 20 history messages (Turns 81..100)"
    );
    assert(
      storedDoc.messages.length === 100 &&
        storedDoc.messages[0].content === "Turn 3" &&
        storedDoc.messages[98].content === "Latest question 101" &&
        storedDoc.messages[99].content === "Reply to: Latest question 101",
      "10. AiConversation keeps only most recent 100 messages after appending 2 turns (dropped Turns 1 & 2)"
    );
    assert(
      res.status === 200 &&
        res.body.userMessage?.content === "Latest question 101" &&
        res.body.assistantMessage?.content === "Reply to: Latest question 101" &&
        res.body.modelUsed === "gemini-3.8-flash",
      "10. chatWithAi preserves exact API response shape { userMessage, assistantMessage, modelUsed }"
    );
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
