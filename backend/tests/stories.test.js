/**
 * Automated Backend Verification Suite for Friends-Only 24-Hour Stories:
 * - Schema & indexes (no TTL index on Story; unique compound index on StoryView)
 * - Upload signature for purpose='story' (no receiverId, pulse/stories/<userId>, 10MB image, 20MB/15s video)
 * - Create story validation (image, video, text, caption, background) & 10/24h rolling cap
 * - Video duration >15s rejection & Cloudinary cleanup
 * - Upload reuse rejection (atomic consume/conflict)
 * - Feed grouping, ordering (unseen first, then latestAt desc), own + friends, excludes expired/non-friends/removed
 * - View idempotency (204), story:view emission on first view only, owner/non-friend/expired rejections
 * - Viewers owner-only endpoint (capped at 50 most recent + totalCount)
 * - Delete owner-only (Cloudinary first, then views, then story; failure preserves story) & story:removed emission
 * - Socket emission targets (accepted friends only for story:new and story:removed)
 * - cleanupExpiredStories (asset first, retry on failure, inside startMediaCleanupScheduler)
 * - cleanupExpiredUploads story-awareness (does not delete referenced story uploads)
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import cloudinary from "../src/lib/cloudinary.js";
import Story, {
  MAX_STORY_CAPTION_LENGTH,
  MAX_STORY_TEXT_LENGTH,
  MAX_STORY_VIDEO_DURATION_SECONDS,
  STORY_TTL_MS,
} from "../src/models/story.model.js";
import StoryView from "../src/models/storyView.model.js";
import {
  MAX_IMAGE_BYTES,
  MAX_STORY_VIDEO_BYTES,
  GRACE_PERIOD_MS,
  STALE_ATTACHING_MS,
  createUploadSignature,
} from "../src/controllers/media.controller.js";
import {
  MAX_STORIES_PER_24H,
  MAX_STORY_VIEWERS,
  createStory,
  deleteStory,
  getStoryFeed,
  getStoryViewers,
  viewStory,
} from "../src/controllers/story.controller.js";
import {
  cleanupExpiredStories,
  cleanupExpiredUploads,
} from "../src/services/mediaCleanup.service.js";
import { RATE_LIMITS } from "../src/config/rateLimits.config.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure deterministic test Cloudinary config without touching real network
process.env.CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "test_cloud";
process.env.CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY || "test_key";
process.env.CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET || "test_secret_12345";
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const USER_A = "65000000000000000000000a";
const USER_B = "65000000000000000000000b";
const USER_C = "65000000000000000000000c";
const USER_D = "65000000000000000000000d"; // non-friend / removed friend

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
    sent: false,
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
    send(payload) {
      this.body = payload ?? null;
      this.sent = true;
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

function makeInMemoryStoryStores({ initialUploads = [], initialStories = [], initialViews = [], users = [] } = {}) {
  const uploads = [...initialUploads];
  const stories = [...initialStories];
  const views = [...initialViews];
  let seq = 1;

  const newOid = () => `66000000000000000000${String(seq++).padStart(4, "0")}`;

  const MediaUploadModel = {
    create: async (doc) => {
      const created = { _id: newOid(), ...doc };
      uploads.push(created);
      return created;
    },
    findOne: async (query) => {
      return (
        uploads.find((u) => {
          if (query.uploadId && u.uploadId !== query.uploadId) return false;
          if (query.publicId && u.publicId !== query.publicId) return false;
          return true;
        }) || null
      );
    },
    findById: async (id) => uploads.find((u) => u._id.toString() === id.toString()) || null,
    find: (query) => {
      const matched = uploads.filter((u) => {
        if (query.status && u.status !== query.status) return false;
        if (query.attachingAt?.$lt) {
          if (!u.attachingAt || new Date(u.attachingAt) >= query.attachingAt.$lt) return false;
        }
        if (query.$or) {
          const ok = query.$or.some((branch) => {
            if (branch.status && u.status !== branch.status) return false;
            if (branch.expiresAt?.$lt && new Date(u.expiresAt) >= branch.expiresAt.$lt) return false;
            if (
              branch.attachingAt?.$lt &&
              (!u.attachingAt || new Date(u.attachingAt) >= branch.attachingAt.$lt)
            ) {
              return false;
            }
            return true;
          });
          if (!ok) return false;
        }
        return true;
      });
      return {
        limit: async (n) => matched.slice(0, n),
      };
    },
    findOneAndUpdate: async (filter, update) => {
      const rec = uploads.find((u) => {
        if (filter._id && u._id.toString() !== filter._id.toString()) return false;
        if (filter.userId && u.userId.toString() !== filter.userId.toString()) return false;
        if (filter.purpose && u.purpose !== filter.purpose) return false;
        if (filter.status && u.status !== filter.status) return false;
        if (filter.expiresAt?.$gt && new Date(u.expiresAt) <= filter.expiresAt.$gt) return false;
        if (filter.expiresAt?.$lt && new Date(u.expiresAt) >= filter.expiresAt.$lt) return false;
        return true;
      });
      if (!rec) return null;
      if (update.$set) Object.assign(rec, update.$set);
      return rec;
    },
    updateOne: async (filter, update) => {
      const rec = uploads.find((u) => {
        if (filter._id && u._id.toString() !== filter._id.toString()) return false;
        if (filter.status && u.status !== filter.status) return false;
        return true;
      });
      if (rec && update.$set) Object.assign(rec, update.$set);
      return { modifiedCount: rec ? 1 : 0 };
    },
  };

  const matchStory = (s, query = {}) => {
    if (query._id && s._id.toString() !== query._id.toString()) return false;
    if (query.userId) {
      if (typeof query.userId === "object" && query.userId.$in) {
        const set = new Set(query.userId.$in.map((x) => x.toString()));
        if (!set.has(s.userId.toString())) return false;
      } else if (s.userId.toString() !== query.userId.toString()) {
        return false;
      }
    }
    if (query["media.uploadId"] && s.media?.uploadId !== query["media.uploadId"]) return false;
    if (query["media.publicId"] && s.media?.publicId !== query["media.publicId"]) return false;
    if (query.createdAt?.$gte && new Date(s.createdAt) < query.createdAt.$gte) return false;
    if (query.expiresAt?.$gt && new Date(s.expiresAt) <= query.expiresAt.$gt) return false;
    if (query.expiresAt?.$lte && new Date(s.expiresAt) > query.expiresAt.$lte) return false;
    if (query.$or) {
      if (!query.$or.some((branch) => matchStory(s, branch))) return false;
    }
    return true;
  };

  const StoryModel = {
    create: async (doc) => {
      if (doc.media?.uploadId && stories.some((s) => s.media?.uploadId === doc.media.uploadId)) {
        const err = new Error("E11000 duplicate media.uploadId");
        err.code = 11000;
        throw err;
      }
      const created = { _id: newOid(), ...doc };
      stories.push(created);
      return created;
    },
    countDocuments: async (query) => stories.filter((s) => matchStory(s, query)).length,
    findOne: async (query) => stories.find((s) => matchStory(s, query)) || null,
    findById: async (id) => stories.find((s) => s._id.toString() === id.toString()) || null,
    find: (query) => {
      const matched = stories.filter((s) => matchStory(s, query));
      const chain = {
        limit: async (n) => matched.slice(0, n),
        then: (resolve, reject) => Promise.resolve(matched).then(resolve, reject),
      };
      return chain;
    },
    deleteOne: async (query) => {
      const idx = stories.findIndex((s) => matchStory(s, query));
      if (idx >= 0) {
        stories.splice(idx, 1);
        return { deletedCount: 1 };
      }
      return { deletedCount: 0 };
    },
  };

  const matchView = (v, query = {}) => {
    if (query.storyId) {
      if (typeof query.storyId === "object" && query.storyId.$in) {
        const set = new Set(query.storyId.$in.map((x) => x.toString()));
        if (!set.has(v.storyId.toString())) return false;
      } else if (v.storyId.toString() !== query.storyId.toString()) {
        return false;
      }
    }
    if (query.viewerId && v.viewerId.toString() !== query.viewerId.toString()) return false;
    return true;
  };

  const StoryViewModel = {
    find: (query) => {
      let matched = views.filter((v) => matchView(v, query));
      const chain = {
        sort(spec) {
          if (spec?.viewedAt === -1) {
            matched = [...matched].sort(
              (a, b) => new Date(b.viewedAt).getTime() - new Date(a.viewedAt).getTime()
            );
          }
          return this;
        },
        limit(n) {
          matched = matched.slice(0, n);
          return this;
        },
        then: (resolve, reject) => Promise.resolve(matched).then(resolve, reject),
      };
      return chain;
    },
    countDocuments: async (query) => views.filter((v) => matchView(v, query)).length,
    findOneAndUpdate: async (filter, update, opts = {}) => {
      const existing = views.find((v) => matchView(v, filter));
      if (existing) return existing;
      if (opts.upsert && update.$setOnInsert) {
        views.push({ _id: newOid(), ...update.$setOnInsert });
      }
      return null;
    },
    deleteMany: async (query) => {
      let count = 0;
      for (let i = views.length - 1; i >= 0; i--) {
        if (matchView(views[i], query)) {
          views.splice(i, 1);
          count++;
        }
      }
      return { deletedCount: count };
    },
  };

  const UserModel = {
    find: (query) => {
      const ids = query?._id?.$in ? new Set(query._id.$in.map((x) => x.toString())) : null;
      const matched = users.filter((u) => !ids || ids.has(u._id.toString()));
      return {
        select() {
          return this;
        },
        then: (resolve, reject) => Promise.resolve(matched).then(resolve, reject),
      };
    },
  };

  const MessageModel = {
    findOne: async () => null,
    findById: async () => null,
  };

  return { uploads, stories, views, MediaUploadModel, StoryModel, StoryViewModel, UserModel, MessageModel };
}

function makeFakeCloudinary({ assets = {}, destroyResults = {}, destroyThrows = false } = {}) {
  const destroyed = [];
  return {
    destroyed,
    utils: {
      api_sign_request: (params) => `sig_${params.public_id}`,
      verify_api_response_signature: () => true,
    },
    api: {
      resource: async (publicId) => {
        if (!assets[publicId]) throw new Error("Not found");
        return assets[publicId];
      },
    },
    uploader: {
      destroy: async (publicId, opts) => {
        destroyed.push({ publicId, opts });
        if (destroyThrows) throw new Error("Cloudinary outage secret=should_not_leak");
        if (destroyResults[publicId]) return destroyResults[publicId];
        return { result: "ok" };
      },
    },
  };
}

async function runTests() {
  console.log("=================================================");
  console.log("   ORBIT: 24-HOUR STORIES BACKEND SUITE");
  console.log("=================================================\n");

  // 1. Schema & index guarantees (NO TTL index on Story)
  console.log("TEST 1: Schema indexes and no TTL index on Story");
  {
    const storyIndexes = Story.schema.indexes();
    const storyPaths = Story.schema.paths;
    const hasTtlIndex =
      storyIndexes.some(([, opts]) => opts && "expireAfterSeconds" in opts) ||
      Boolean(storyPaths.expiresAt?.options?.expires);
    const hasUserIdIndex = Boolean(storyPaths.userId?.options?.index);
    const hasExpiresAtIndex = Boolean(storyPaths.expiresAt?.options?.index);

    const viewIndexes = StoryView.schema.indexes();
    const hasUniqueCompound = viewIndexes.some(
      ([spec, opts]) => spec.storyId === 1 && spec.viewerId === 1 && opts?.unique === true
    );
    const hasViewStoryIdIndex = Boolean(StoryView.schema.paths.storyId?.options?.index);

    assert(
      !hasTtlIndex && hasUserIdIndex && hasExpiresAtIndex,
      "Story indexes userId and expiresAt with NO MongoDB TTL index"
    );
    assert(
      hasUniqueCompound && hasViewStoryIdIndex,
      "StoryView has unique compound index (storyId, viewerId) and storyId index"
    );
    assert(
      Boolean(RATE_LIMITS.STORY_CREATE && RATE_LIMITS.STORY_READ && RATE_LIMITS.STORY_VIEW && RATE_LIMITS.STORY_DELETE),
      "Rate limit config defines STORY_CREATE, STORY_READ, STORY_VIEW, STORY_DELETE"
    );
  }

  // 2. Upload signature for purpose='story'
  console.log("\nTEST 2: POST /api/media/signature with purpose='story'");
  {
    const store = makeInMemoryStoryStores();
    const fakeCloud = makeFakeCloudinary();
    const deps = {
      MediaUploadModel: store.MediaUploadModel,
      cloudinaryClient: fakeCloud,
      now: () => FIXED_NOW,
    };

    const imgRes = makeMockRes();
    await createUploadSignature(
      { user: { _id: USER_A }, body: { purpose: "story", resourceType: "image" } },
      imgRes,
      deps
    );
    assert(
      imgRes.statusCode === 200 &&
        imgRes.body.purpose === "story" &&
        !("receiverId" in imgRes.body) &&
        imgRes.body.assetFolder === `pulse/stories/${USER_A}` &&
        imgRes.body.maxFileSize === MAX_IMAGE_BYTES &&
        store.uploads[0].purpose === "story" &&
        store.uploads[0].receiverId === null,
      "Image story signature requires no receiverId, uses pulse/stories/<userId>, 10MB cap"
    );

    const vidRes = makeMockRes();
    await createUploadSignature(
      { user: { _id: USER_A }, body: { purpose: "story", resourceType: "video" } },
      vidRes,
      deps
    );
    assert(
      vidRes.statusCode === 200 &&
        vidRes.body.assetFolder === `pulse/stories/${USER_A}` &&
        vidRes.body.maxFileSize === MAX_STORY_VIDEO_BYTES &&
        vidRes.body.maxDurationSeconds === MAX_STORY_VIDEO_DURATION_SECONDS,
      "Video story signature enforces 20MB and 15s max duration policy"
    );
  }

  // 3. POST /api/stories payload validation for text, image, video
  console.log("\nTEST 3: Story creation validation");
  {
    const store = makeInMemoryStoryStores();
    const ioServer = makeMockIo();
    const deps = {
      StoryModel: store.StoryModel,
      MediaUploadModel: store.MediaUploadModel,
      getFriendIdsFn: async () => new Set([USER_B, USER_C]),
      ioServer,
      now: () => FIXED_NOW,
    };

    const badType = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "audio" } }, badType, deps);
    const emptyText = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "text", text: "   ", background: "eclipse" } }, emptyText, deps);
    const longText = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "text", text: "x".repeat(MAX_STORY_TEXT_LENGTH + 1), background: "eclipse" } }, longText, deps);
    const badBg = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "text", text: "hi", background: "neon-lime" } }, badBg, deps);
    const longCap = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "text", text: "hi", background: "eclipse", caption: "c".repeat(MAX_STORY_CAPTION_LENGTH + 1) } }, longCap, deps);
    const missingUpload = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "image" } }, missingUpload, deps);

    assert(
      badType.statusCode === 400 &&
        emptyText.statusCode === 400 &&
        longText.statusCode === 400 &&
        badBg.statusCode === 400 &&
        longCap.statusCode === 400 &&
        missingUpload.statusCode === 400 &&
        store.stories.length === 0 &&
        ioServer.emissions.length === 0,
      "Rejects invalid type, empty/long text, invalid background, long caption, missing uploadId"
    );

    const okText = makeMockRes();
    await createStory(
      { user: { _id: USER_A }, body: { type: "text", text: "  Hello Orbit  ", background: "eclipse", caption: " mood " } },
      okText,
      deps
    );
    const expectedExpiry = new Date(FIXED_NOW + STORY_TTL_MS).toISOString();
    const emittedRooms = ioServer.emissions.map((e) => e.room).sort();
    assert(
      okText.statusCode === 201 &&
        okText.body.text === "Hello Orbit" &&
        okText.body.caption === "mood" &&
        okText.body.background === "eclipse" &&
        okText.body.expiresAt === expectedExpiry &&
        emittedRooms.join(",") === [USER_B, USER_C].sort().join(",") &&
        ioServer.emissions.every((e) => e.event === "story:new" && e.payload.userId === USER_A && e.payload.storyId === okText.body._id),
      "Valid text story returns 201 with +24h expiry and emits story:new only to accepted friends"
    );
  }

  // 4. Rolling 24h limit (max 10 per user)
  console.log("\nTEST 4: Rolling 24-hour story limit (10/24h)");
  {
    const store = makeInMemoryStoryStores();
    const ioServer = makeMockIo();
    const deps = {
      StoryModel: store.StoryModel,
      MediaUploadModel: store.MediaUploadModel,
      getFriendIdsFn: async () => new Set([USER_B]),
      ioServer,
      now: () => FIXED_NOW,
    };

    let lastOk = 0;
    for (let i = 0; i < MAX_STORIES_PER_24H; i++) {
      const r = makeMockRes();
      await createStory({ user: { _id: USER_A }, body: { type: "text", text: `s${i}`, background: "violet" } }, r, deps);
      lastOk = r.statusCode;
    }

    const eleventh = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "text", text: "s11", background: "violet" } }, eleventh, deps);

    assert(
      lastOk === 201 && eleventh.statusCode === 429 && store.stories.length === MAX_STORIES_PER_24H,
      "Allows 10 stories per rolling 24h and rejects the 11th with 429"
    );
  }

  // 5. Video > 15s rejection & upload reuse rejection
  console.log("\nTEST 5: Video duration verification & upload reuse protection");
  {
    const store = makeInMemoryStoryStores();
    const fakeCloud = makeFakeCloudinary({
      assets: {
        "story_up_long": {
          public_id: "story_up_long",
          asset_folder: `pulse/stories/${USER_A}`,
          resource_type: "video",
          format: "mp4",
          bytes: 5 * 1024 * 1024,
          duration: 16.2,
          width: 720,
          height: 1280,
          secure_url: "https://res.cloudinary.com/test/video/upload/story_up_long.mp4",
        },
        "story_up_ok": {
          public_id: "story_up_ok",
          asset_folder: `pulse/stories/${USER_A}`,
          resource_type: "video",
          format: "mp4",
          bytes: 5 * 1024 * 1024,
          duration: 12.5,
          width: 720,
          height: 1280,
          secure_url: "https://res.cloudinary.com/test/video/upload/story_up_ok.mp4",
        },
      },
    });

    await store.MediaUploadModel.create({
      uploadId: "up_long",
      userId: USER_A,
      receiverId: null,
      purpose: "story",
      resourceType: "video",
      assetFolder: `pulse/stories/${USER_A}`,
      publicId: "story_up_long",
      status: "pending",
      expiresAt: new Date(FIXED_NOW + 600_000),
    });
    await store.MediaUploadModel.create({
      uploadId: "up_ok",
      userId: USER_A,
      receiverId: null,
      purpose: "story",
      resourceType: "video",
      assetFolder: `pulse/stories/${USER_A}`,
      publicId: "story_up_ok",
      status: "pending",
      expiresAt: new Date(FIXED_NOW + 600_000),
    });

    const deps = {
      StoryModel: store.StoryModel,
      MediaUploadModel: store.MediaUploadModel,
      cloudinaryClient: fakeCloud,
      getFriendIdsFn: async () => new Set([USER_B]),
      ioServer: makeMockIo(),
      now: () => FIXED_NOW,
    };

    const tooLongRes = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "video", uploadId: "up_long" } }, tooLongRes, deps);
    assert(
      tooLongRes.statusCode === 400 &&
        fakeCloud.destroyed.some((d) => d.publicId === "story_up_long" && d.opts.resource_type === "video") &&
        store.uploads[0].status === "cleaned",
      "Video >15s is rejected, destroyed on Cloudinary, and marked cleaned"
    );

    const okVidRes = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "video", uploadId: "up_ok", caption: "clip" } }, okVidRes, deps);
    assert(
      okVidRes.statusCode === 201 &&
        okVidRes.body.media?.durationSeconds === 12.5 &&
        store.uploads[1].status === "consumed" &&
        Boolean(store.uploads[1].storyId),
      "Valid video (<=15s) creates story and atomically marks upload consumed"
    );

    const reuseRes = makeMockRes();
    await createStory({ user: { _id: USER_A }, body: { type: "video", uploadId: "up_ok" } }, reuseRes, deps);
    assert(
      reuseRes.statusCode === 409 && store.stories.length === 1,
      "Reusing an already-consumed uploadId is rejected with 409"
    );
  }

  // 6. Feed grouping, ordering, and access control
  console.log("\nTEST 6: GET /api/stories/feed grouping, ordering, and visibility");
  {
    const users = [
      { _id: USER_A, fullName: "Alice", profilePic: "" },
      { _id: USER_B, fullName: "Bob", profilePic: "" },
      { _id: USER_C, fullName: "Cara", profilePic: "" },
      { _id: USER_D, fullName: "Dan Removed", profilePic: "" },
    ];
    const store = makeInMemoryStoryStores({
      users,
      initialStories: [
        // Own story (latest, but viewer's own group has hasUnseen: false)
        { _id: "660000000000000000000101", userId: USER_A, type: "text", text: "mine", background: "eclipse", createdAt: new Date(FIXED_NOW - 1000), expiresAt: new Date(FIXED_NOW + 3600_000) },
        // Friend B: unseen, older than Friend C
        { _id: "660000000000000000000102", userId: USER_B, type: "text", text: "bob1", background: "violet", createdAt: new Date(FIXED_NOW - 5000), expiresAt: new Date(FIXED_NOW + 3600_000) },
        // Friend C: already viewed by A, newer than Friend B
        { _id: "660000000000000000000103", userId: USER_C, type: "text", text: "cara1", background: "corona", createdAt: new Date(FIXED_NOW - 2000), expiresAt: new Date(FIXED_NOW + 3600_000) },
        // Friend B: expired story (must be hidden)
        { _id: "660000000000000000000104", userId: USER_B, type: "text", text: "bob_old", background: "midnight", createdAt: new Date(FIXED_NOW - 90000), expiresAt: new Date(FIXED_NOW - 100) },
        // Non-friend / removed friend D (must be hidden)
        { _id: "660000000000000000000105", userId: USER_D, type: "text", text: "dan1", background: "crimson", createdAt: new Date(FIXED_NOW - 500), expiresAt: new Date(FIXED_NOW + 3600_000) },
      ],
      initialViews: [
        { _id: "v1", storyId: "660000000000000000000103", viewerId: USER_A, viewedAt: new Date(FIXED_NOW - 1500) },
      ],
    });

    const feedRes = makeMockRes();
    await getStoryFeed(
      { user: { _id: USER_A } },
      feedRes,
      {
        StoryModel: store.StoryModel,
        StoryViewModel: store.StoryViewModel,
        UserModel: store.UserModel,
        getFriendIdsFn: async () => new Set([USER_B, USER_C]),
        now: () => FIXED_NOW,
      }
    );

    const groupOrder = feedRes.body.map((g) => g.user._id);
    assert(
      feedRes.statusCode === 200 &&
        groupOrder.join(",") === `${USER_B},${USER_A},${USER_C}` &&
        feedRes.body[0].hasUnseen === true &&
        feedRes.body[0].stories.length === 1 &&
        feedRes.body[1].hasUnseen === false &&
        feedRes.body[2].hasUnseen === false &&
        !feedRes.body.some((g) => g.user._id === USER_D),
      "Feed orders unseen groups first then latestAt desc, excludes expired and non/removed friends"
    );
  }

  // 7. View idempotency & owner-only viewers endpoint
  console.log("\nTEST 7: POST /api/stories/:id/view & GET /api/stories/:id/viewers");
  {
    const users = Array.from({ length: 55 }, (_, i) => ({
      _id: `650000000000000000001${String(i).padStart(3, "0")}`,
      fullName: `Viewer ${i}`,
      profilePic: "",
    }));
    const storyId = "660000000000000000000201";
    const expiredId = "660000000000000000000202";
    const store = makeInMemoryStoryStores({
      users,
      initialStories: [
        { _id: storyId, userId: USER_A, type: "text", text: "active", background: "eclipse", createdAt: new Date(FIXED_NOW - 1000), expiresAt: new Date(FIXED_NOW + 3600_000) },
        { _id: expiredId, userId: USER_A, type: "text", text: "expired", background: "eclipse", createdAt: new Date(FIXED_NOW - 90000), expiresAt: new Date(FIXED_NOW - 1000) },
      ],
    });
    const ioServer = makeMockIo();
    const viewDeps = {
      StoryModel: store.StoryModel,
      StoryViewModel: store.StoryViewModel,
      areFriendsFn: async (u1, u2) =>
        (u1.toString() === USER_B && u2.toString() === USER_A) ||
        (u1.toString() === USER_A && u2.toString() === USER_B),
      ioServer,
      now: () => FIXED_NOW,
    };

    const selfView = makeMockRes();
    await viewStory({ user: { _id: USER_A }, params: { id: storyId } }, selfView, viewDeps);
    const nonFriendView = makeMockRes();
    await viewStory({ user: { _id: USER_D }, params: { id: storyId } }, nonFriendView, viewDeps);
    const expiredView = makeMockRes();
    await viewStory({ user: { _id: USER_B }, params: { id: expiredId } }, expiredView, viewDeps);

    assert(
      selfView.statusCode === 403 && nonFriendView.statusCode === 403 && expiredView.statusCode === 404,
      "Rejects owner self-view (403), non-friend view (403), and expired story view (404)"
    );

    const firstView = makeMockRes();
    await viewStory({ user: { _id: USER_B }, params: { id: storyId } }, firstView, viewDeps);
    const secondView = makeMockRes();
    await viewStory({ user: { _id: USER_B }, params: { id: storyId } }, secondView, viewDeps);

    assert(
      firstView.statusCode === 204 &&
        secondView.statusCode === 204 &&
        ioServer.emissions.length === 1 &&
        ioServer.emissions[0].room === USER_A &&
        ioServer.emissions[0].event === "story:view" &&
        ioServer.emissions[0].payload.viewerId === USER_B,
      "View is idempotent (204) and emits story:view to owner room only on first view"
    );

    // Seed 55 views to verify viewers cap (50) + totalCount (55)
    store.views.length = 0;
    for (let i = 0; i < 55; i++) {
      store.views.push({
        _id: `vw_${i}`,
        storyId,
        viewerId: users[i]._id,
        viewedAt: new Date(FIXED_NOW - (55 - i) * 1000),
      });
    }

    const nonOwnerViewers = makeMockRes();
    await getStoryViewers(
      { user: { _id: USER_B }, params: { id: storyId } },
      nonOwnerViewers,
      { StoryModel: store.StoryModel, StoryViewModel: store.StoryViewModel, UserModel: store.UserModel }
    );
    const ownerViewers = makeMockRes();
    await getStoryViewers(
      { user: { _id: USER_A }, params: { id: storyId } },
      ownerViewers,
      { StoryModel: store.StoryModel, StoryViewModel: store.StoryViewModel, UserModel: store.UserModel }
    );

    assert(
      nonOwnerViewers.statusCode === 403 &&
        ownerViewers.statusCode === 200 &&
        ownerViewers.body.viewers.length === MAX_STORY_VIEWERS &&
        ownerViewers.body.totalCount === 55 &&
        ownerViewers.body.viewers[0].user._id === users[54]._id,
      "GET /api/stories/:id/viewers is owner-only and returns 50 most recent + totalCount"
    );
  }

  // 8. DELETE /api/stories/:id (order of deletion, failure safety, socket targets)
  console.log("\nTEST 8: DELETE /api/stories/:id");
  {
    const storyId = "660000000000000000000301";
    const store = makeInMemoryStoryStores({
      initialStories: [
        {
          _id: storyId,
          userId: USER_A,
          type: "image",
          media: { uploadId: "u301", publicId: "story_u301", url: "https://res.cloudinary.com/t/story_u301.png", resourceType: "image" },
          createdAt: new Date(FIXED_NOW - 1000),
          expiresAt: new Date(FIXED_NOW + 3600_000),
        },
      ],
      initialViews: [{ _id: "vw_301", storyId, viewerId: USER_B, viewedAt: new Date(FIXED_NOW) }],
    });
    const ioServer = makeMockIo();

    // Non-owner rejected
    const forbiddenDel = makeMockRes();
    await deleteStory(
      { user: { _id: USER_B }, params: { id: storyId } },
      forbiddenDel,
      {
        StoryModel: store.StoryModel,
        StoryViewModel: store.StoryViewModel,
        cloudinaryClient: makeFakeCloudinary(),
        getFriendIdsFn: async () => new Set([USER_B]),
        ioServer,
      }
    );
    assert(forbiddenDel.statusCode === 403 && store.stories.length === 1, "Non-owner delete rejected with 403");

    // Cloudinary failure keeps story & views intact
    const failCloud = makeFakeCloudinary({ destroyThrows: true });
    const failDel = makeMockRes();
    await deleteStory(
      { user: { _id: USER_A }, params: { id: storyId } },
      failDel,
      {
        StoryModel: store.StoryModel,
        StoryViewModel: store.StoryViewModel,
        cloudinaryClient: failCloud,
        getFriendIdsFn: async () => new Set([USER_B, USER_C]),
        ioServer,
      }
    );
    assert(
      failDel.statusCode === 500 &&
        store.stories.length === 1 &&
        store.views.length === 1 &&
        ioServer.emissions.length === 0,
      "Cloudinary destroy failure aborts delete leaving story, views, and rooms untouched"
    );

    // Success deletes asset -> views -> story and emits story:removed to accepted friends
    const okCloud = makeFakeCloudinary();
    const okDel = makeMockRes();
    await deleteStory(
      { user: { _id: USER_A }, params: { id: storyId } },
      okDel,
      {
        StoryModel: store.StoryModel,
        StoryViewModel: store.StoryViewModel,
        cloudinaryClient: okCloud,
        getFriendIdsFn: async () => new Set([USER_B, USER_C]),
        ioServer,
      }
    );
    const rooms = ioServer.emissions.map((e) => e.room).sort();
    assert(
      okDel.statusCode === 200 &&
        okCloud.destroyed.length === 1 &&
        store.views.length === 0 &&
        store.stories.length === 0 &&
        rooms.join(",") === [USER_B, USER_C].sort().join(",") &&
        ioServer.emissions.every((e) => e.event === "story:removed" && e.payload.storyId === storyId),
      "Owner delete removes Cloudinary asset, views, and story, then emits story:removed to friends only"
    );
  }

  // 9. cleanupExpiredStories (retry on failure, scheduler integration)
  console.log("\nTEST 9: cleanupExpiredStories & scheduler integration");
  {
    const store = makeInMemoryStoryStores({
      initialStories: [
        {
          _id: "660000000000000000000401",
          userId: USER_A,
          type: "image",
          media: { uploadId: "u401", publicId: "story_u401", url: "https://x", resourceType: "image" },
          createdAt: new Date(FIXED_NOW - 90000),
          expiresAt: new Date(FIXED_NOW - 1000),
        },
        {
          _id: "660000000000000000000402",
          userId: USER_A,
          type: "text",
          text: "still active",
          background: "eclipse",
          createdAt: new Date(FIXED_NOW - 1000),
          expiresAt: new Date(FIXED_NOW + 3600_000),
        },
      ],
      initialViews: [
        { _id: "vw_401", storyId: "660000000000000000000401", viewerId: USER_B, viewedAt: new Date(FIXED_NOW - 5000) },
      ],
    });

    // First sweep fails destroy -> story & views retained for retry
    const failRes = await cleanupExpiredStories({
      StoryModel: store.StoryModel,
      StoryViewModel: store.StoryViewModel,
      cloudinaryClient: makeFakeCloudinary({ destroyThrows: true }),
      now: () => FIXED_NOW,
    });
    assert(
      failRes.cleanedCount === 0 &&
        failRes.failedCount === 1 &&
        store.stories.length === 2 &&
        store.views.length === 1,
      "cleanupExpiredStories retains expired story and views when Cloudinary destroy fails"
    );

    // Second sweep succeeds -> removes asset, views, and expired story; active untouched
    const okCloud = makeFakeCloudinary();
    const okRes = await cleanupExpiredStories({
      StoryModel: store.StoryModel,
      StoryViewModel: store.StoryViewModel,
      cloudinaryClient: okCloud,
      now: () => FIXED_NOW,
    });
    const schedulerSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/services/mediaCleanup.service.js"),
      "utf8"
    );
    assert(
      okRes.cleanedCount === 1 &&
        okRes.failedCount === 0 &&
        okCloud.destroyed.length === 1 &&
        store.views.length === 0 &&
        store.stories.length === 1 &&
        store.stories[0]._id === "660000000000000000000402" &&
        schedulerSrc.includes("cleanupExpiredStories()"),
      "cleanupExpiredStories deletes asset, views, and expired story inside existing scheduler"
    );
  }

  // 10. cleanupExpiredUploads recognizes purpose='story'
  console.log("\nTEST 10: cleanupExpiredUploads protects referenced story uploads");
  {
    const store = makeInMemoryStoryStores({
      initialUploads: [
        // Stale attaching record whose Story was already created
        {
          _id: "660000000000000000000501",
          uploadId: "up_stale_story",
          userId: USER_A,
          purpose: "story",
          resourceType: "image",
          publicId: "story_stale",
          status: "attaching",
          attachingAt: new Date(FIXED_NOW - STALE_ATTACHING_MS - 5000),
          expiresAt: new Date(FIXED_NOW + 60_000),
        },
        // Expired pending record whose Story was already created (should heal to consumed, NOT delete)
        {
          _id: "660000000000000000000502",
          uploadId: "up_ref_story",
          userId: USER_A,
          purpose: "story",
          resourceType: "image",
          publicId: "story_ref",
          status: "pending",
          expiresAt: new Date(FIXED_NOW - GRACE_PERIOD_MS - 5000),
        },
        // Truly orphaned expired story upload (should be destroyed & marked cleaned)
        {
          _id: "660000000000000000000503",
          uploadId: "up_orphan_story",
          userId: USER_A,
          purpose: "story",
          resourceType: "video",
          publicId: "story_orphan",
          status: "pending",
          expiresAt: new Date(FIXED_NOW - GRACE_PERIOD_MS - 5000),
        },
      ],
      initialStories: [
        {
          _id: "660000000000000000000511",
          userId: USER_A,
          type: "image",
          media: { uploadId: "up_stale_story", publicId: "story_stale", url: "https://x", resourceType: "image" },
          createdAt: new Date(FIXED_NOW - 60_000),
          expiresAt: new Date(FIXED_NOW + 3600_000),
        },
        {
          _id: "660000000000000000000512",
          userId: USER_A,
          type: "image",
          media: { uploadId: "up_ref_story", publicId: "story_ref", url: "https://x", resourceType: "image" },
          createdAt: new Date(FIXED_NOW - 60_000),
          expiresAt: new Date(FIXED_NOW + 3600_000),
        },
      ],
    });

    const cloud = makeFakeCloudinary();
    const res = await cleanupExpiredUploads({
      MediaUploadModel: store.MediaUploadModel,
      MessageModel: store.MessageModel,
      StoryModel: store.StoryModel,
      cloudinaryClient: cloud,
      now: () => FIXED_NOW,
    });

    assert(
      res.cleanedCount === 1 &&
        store.uploads[0].status === "consumed" &&
        store.uploads[0].storyId === "660000000000000000000511" &&
        store.uploads[1].status === "consumed" &&
        store.uploads[1].storyId === "660000000000000000000512" &&
        store.uploads[2].status === "cleaned" &&
        cloud.destroyed.length === 1 &&
        cloud.destroyed[0].publicId === "story_orphan",
      "cleanupExpiredUploads heals referenced story uploads to consumed and destroys only orphaned assets"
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
