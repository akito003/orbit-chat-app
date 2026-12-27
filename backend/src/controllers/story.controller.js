import cloudinary from "../lib/cloudinary.js";
import Story, {
  MAX_STORY_CAPTION_LENGTH,
  MAX_STORY_TEXT_LENGTH,
  STORY_BACKGROUNDS,
  STORY_TTL_MS,
  STORY_TYPES,
} from "../models/story.model.js";
import StoryView from "../models/storyView.model.js";
import User from "../models/user.model.js";
import Friendship from "../models/friendship.model.js";
import MediaUpload from "../models/mediaUpload.model.js";
import {
  areUsersFriends,
  getAcceptedFriendIds,
  isValidObjectId,
  sanitizePublicUser,
} from "../lib/friendship.js";
import { io } from "../lib/socket.js";
import {
  markStoryUploadConsumed,
  releaseStoryUploadLock,
  verifyAndClaimStoryUpload,
} from "./media.controller.js";

export const MAX_STORIES_PER_24H = 10;
export const MAX_STORY_VIEWERS = 50;

const ALLOWED_TYPES = new Set(STORY_TYPES);
const ALLOWED_BACKGROUNDS = new Set(STORY_BACKGROUNDS);

function resolveDeps(deps = {}) {
  const FriendshipModel = deps.FriendshipModel || Friendship;
  return {
    StoryModel: deps.StoryModel || Story,
    StoryViewModel: deps.StoryViewModel || StoryView,
    UserModel: deps.UserModel || User,
    MediaUploadModel: deps.MediaUploadModel || MediaUpload,
    FriendshipModel,
    getFriendIdsFn:
      deps.getFriendIdsFn ||
      ((userId) => getAcceptedFriendIds(userId, { FriendshipModel })),
    areFriendsFn:
      deps.areFriendsFn ||
      ((userA, userB) => areUsersFriends(userA, userB, { FriendshipModel })),
    verifyStoryUploadFn: deps.verifyStoryUploadFn || verifyAndClaimStoryUpload,
    markStoryConsumedFn: deps.markStoryConsumedFn || markStoryUploadConsumed,
    releaseStoryLockFn: deps.releaseStoryLockFn || releaseStoryUploadLock,
    cloudinaryClient: deps.cloudinaryClient || cloudinary,
    ioServer: deps.ioServer || io,
    now: deps.now || (() => Date.now()),
  };
}

function emitToFriends(friendIds, event, payload, ioServer, excludeId = null) {
  if (!ioServer || typeof ioServer.to !== "function") return;
  for (const friendId of friendIds || []) {
    if (friendId && friendId !== excludeId) {
      ioServer.to(friendId).emit(event, payload);
    }
  }
}

function serializeStory(doc, { viewedByMe = false } = {}) {
  const plain = typeof doc?.toObject === "function" ? doc.toObject() : doc;
  return {
    _id: plain._id?.toString ? plain._id.toString() : plain._id,
    userId: plain.userId?.toString ? plain.userId.toString() : plain.userId,
    type: plain.type,
    media: plain.media
      ? {
          url: plain.media.url,
          resourceType: plain.media.resourceType,
          width: plain.media.width ?? null,
          height: plain.media.height ?? null,
          durationSeconds: plain.media.durationSeconds ?? null,
        }
      : null,
    text: plain.text || "",
    background: plain.background || null,
    caption: plain.caption || "",
    createdAt: new Date(plain.createdAt).toISOString(),
    expiresAt: new Date(plain.expiresAt).toISOString(),
    viewedByMe,
  };
}

/**
 * POST /api/stories
 * Creates an image, video (<=15s, <=20MB), or text story (<=200 chars + preset background).
 * Enforces a rolling limit of 10 stories per user per 24 hours.
 */
export const createStory = async (req, res, deps = {}) => {
  const {
    StoryModel,
    MediaUploadModel,
    verifyStoryUploadFn,
    markStoryConsumedFn,
    releaseStoryLockFn,
    cloudinaryClient,
    getFriendIdsFn,
    ioServer,
    now,
  } = resolveDeps(deps);

  let claimedUploadRecord = null;

  try {
    const userId = req.user._id;
    const userIdStr = userId.toString();
    const {
      type,
      uploadId,
      publicId,
      version,
      signature,
      text: rawText,
      background: rawBackground,
      caption: rawCaption,
    } = req.body || {};

    if (typeof type !== "string" || !ALLOWED_TYPES.has(type)) {
      return res.status(400).json({
        message: "Story type must be 'image', 'video', or 'text'.",
      });
    }

    if (rawCaption !== undefined && rawCaption !== null && typeof rawCaption !== "string") {
      return res.status(400).json({ message: "Caption must be a string." });
    }
    const caption = typeof rawCaption === "string" ? rawCaption.trim() : "";
    if (caption.length > MAX_STORY_CAPTION_LENGTH) {
      return res.status(400).json({
        message: `Caption cannot exceed ${MAX_STORY_CAPTION_LENGTH} characters.`,
      });
    }

    const currentMs = now();
    const windowStart = new Date(currentMs - STORY_TTL_MS);
    const recentCount = await StoryModel.countDocuments({
      userId,
      createdAt: { $gte: windowStart },
    });
    if (recentCount >= MAX_STORIES_PER_24H) {
      return res.status(429).json({
        message: `You can post at most ${MAX_STORIES_PER_24H} stories every 24 hours.`,
      });
    }

    let media = null;
    let text = "";
    let background = null;

    if (type === "text") {
      if (typeof rawText !== "string" || !rawText.trim()) {
        return res.status(400).json({
          message: "Text stories require non-empty text.",
        });
      }
      text = rawText.trim();
      if (text.length > MAX_STORY_TEXT_LENGTH) {
        return res.status(400).json({
          message: `Story text cannot exceed ${MAX_STORY_TEXT_LENGTH} characters.`,
        });
      }
      if (typeof rawBackground !== "string" || !ALLOWED_BACKGROUNDS.has(rawBackground)) {
        return res.status(400).json({
          message: `Background must be one of: ${STORY_BACKGROUNDS.join(", ")}.`,
        });
      }
      background = rawBackground;
    } else {
      const verification = await verifyStoryUploadFn({
        uploadId,
        publicId,
        version,
        signature,
        userId,
        expectedType: type,
        deps: { MediaUploadModel, StoryModel, cloudinaryClient, now },
      });
      media = verification.media;
      claimedUploadRecord = verification.uploadRecord;
    }

    const createdAt = new Date(currentMs);
    const expiresAt = new Date(currentMs + STORY_TTL_MS);

    const created = await StoryModel.create({
      userId,
      type,
      media,
      text,
      background,
      caption,
      createdAt,
      expiresAt,
    });

    if (claimedUploadRecord) {
      try {
        await markStoryConsumedFn(claimedUploadRecord._id, created._id, {
          MediaUploadModel,
          now,
        });
      } catch (consumeErr) {
        console.error("Failed to mark story upload consumed:", consumeErr.message);
      }
      claimedUploadRecord = null;
    }

    const friendIds = await getFriendIdsFn(userId);
    emitToFriends(
      friendIds,
      "story:new",
      { userId: userIdStr, storyId: created._id.toString() },
      ioServer,
      userIdStr
    );

    return res.status(201).json(serializeStory(created, { viewedByMe: false }));
  } catch (error) {
    if (claimedUploadRecord) {
      try {
        await releaseStoryLockFn(claimedUploadRecord._id, {
          MediaUploadModel,
          StoryModel,
        });
      } catch (releaseErr) {
        console.error("Failed to release story upload lock:", releaseErr.message);
      }
    }
    if (error?.code === 11000) {
      return res.status(409).json({
        message: "This upload has already been used for a story.",
      });
    }
    if (error?.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error("Error in createStory controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * GET /api/stories/feed
 * Viewer's own active stories plus accepted friends' active stories, grouped by user.
 * Unseen groups first, then sorted by latest story descending.
 */
export const getStoryFeed = async (req, res, deps = {}) => {
  const { StoryModel, StoryViewModel, UserModel, getFriendIdsFn, now } = resolveDeps(deps);

  try {
    const myId = req.user._id;
    const myIdStr = myId.toString();
    const currentDate = new Date(now());

    // Re-check accepted friends at request time
    const friendIds = await getFriendIdsFn(myId);
    const allowedUserIds = [myIdStr, ...Array.from(friendIds || [])];

    const activeStories = await StoryModel.find({
      userId: { $in: allowedUserIds },
      expiresAt: { $gt: currentDate },
    });

    if (!activeStories || activeStories.length === 0) {
      return res.status(200).json([]);
    }

    const storyIds = activeStories.map((s) => s._id);
    const myViews = await StoryViewModel.find({
      storyId: { $in: storyIds },
      viewerId: myId,
    });
    const viewedStoryIdSet = new Set(
      (myViews || []).map((v) => v.storyId?.toString?.()).filter(Boolean)
    );

    const uniqueUserIds = Array.from(
      new Set(activeStories.map((s) => s.userId?.toString?.()).filter(Boolean))
    );

    let userQuery = UserModel.find({ _id: { $in: uniqueUserIds } });
    if (typeof userQuery?.select === "function") {
      userQuery = userQuery.select("_id fullName profilePic");
    }
    const users = await userQuery;
    const userMap = new Map();
    for (const u of users || []) {
      userMap.set(u._id.toString(), sanitizePublicUser(u));
    }

    const grouped = new Map();
    for (const story of activeStories) {
      const uid = story.userId?.toString?.();
      if (!uid) continue;
      const author = userMap.get(uid);
      if (!author) continue;

      const storyIdStr = story._id.toString();
      const viewedByMe = uid === myIdStr ? true : viewedStoryIdSet.has(storyIdStr);

      if (!grouped.has(uid)) {
        grouped.set(uid, {
          user: author,
          stories: [],
          hasUnseen: false,
          latestAt: null,
          _latestMs: 0,
        });
      }

      const group = grouped.get(uid);
      const serialized = serializeStory(story, { viewedByMe });
      group.stories.push(serialized);

      if (uid !== myIdStr && !viewedByMe) {
        group.hasUnseen = true;
      }

      const createdMs = new Date(story.createdAt).getTime() || 0;
      if (createdMs > group._latestMs) {
        group._latestMs = createdMs;
        group.latestAt = new Date(createdMs).toISOString();
      }
    }

    const feed = Array.from(grouped.values()).map((group) => {
      group.stories.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      return {
        user: group.user,
        stories: group.stories,
        hasUnseen: group.hasUnseen,
        latestAt: group.latestAt,
      };
    });

    feed.sort((a, b) => {
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      const tA = a.latestAt ? new Date(a.latestAt).getTime() : 0;
      const tB = b.latestAt ? new Date(b.latestAt).getTime() : 0;
      return tB - tA;
    });

    return res.status(200).json(feed);
  } catch (error) {
    console.error("Error in getStoryFeed controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * POST /api/stories/:id/view
 * Idempotent view recording. Only accepted non-owner friends may record a view.
 * Responds 204; emits `story:view` to owner only on first view.
 */
export const viewStory = async (req, res, deps = {}) => {
  const { StoryModel, StoryViewModel, areFriendsFn, ioServer, now } = resolveDeps(deps);

  try {
    const storyId = req.params.id;
    const myId = req.user._id;
    const myIdStr = myId.toString();

    if (!isValidObjectId(storyId)) {
      return res.status(400).json({ message: "Invalid story ID" });
    }

    const story = await StoryModel.findById(storyId);
    const currentMs = now();
    if (!story || new Date(story.expiresAt).getTime() <= currentMs) {
      return res.status(404).json({ message: "Story not found" });
    }

    const ownerIdStr = story.userId.toString();
    if (ownerIdStr === myIdStr) {
      return res.status(403).json({
        message: "Owners cannot record views on their own stories.",
      });
    }

    const isFriend = await areFriendsFn(myId, ownerIdStr);
    if (!isFriend) {
      return res.status(403).json({
        message: "Forbidden: only accepted friends can view this story.",
      });
    }

    let isFirstView = false;
    try {
      const existing = await StoryViewModel.findOneAndUpdate(
        { storyId: story._id, viewerId: myId },
        { $setOnInsert: { storyId: story._id, viewerId: myId, viewedAt: new Date(currentMs) } },
        { upsert: true, new: false }
      );
      isFirstView = !existing;
    } catch (err) {
      if (err?.code === 11000) {
        isFirstView = false;
      } else {
        throw err;
      }
    }

    if (isFirstView && ioServer && typeof ioServer.to === "function") {
      ioServer.to(ownerIdStr).emit("story:view", {
        storyId: story._id.toString(),
        viewerId: myIdStr,
      });
    }

    return res.status(204).send();
  } catch (error) {
    console.error("Error in viewStory controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * GET /api/stories/:id/viewers
 * Owner only: up to 50 most recent viewers { user, viewedAt } plus totalCount.
 */
export const getStoryViewers = async (req, res, deps = {}) => {
  const { StoryModel, StoryViewModel, UserModel } = resolveDeps(deps);

  try {
    const storyId = req.params.id;
    const myIdStr = req.user._id.toString();

    if (!isValidObjectId(storyId)) {
      return res.status(400).json({ message: "Invalid story ID" });
    }

    const story = await StoryModel.findById(storyId);
    if (!story) {
      return res.status(404).json({ message: "Story not found" });
    }

    if (story.userId.toString() !== myIdStr) {
      return res.status(403).json({
        message: "Forbidden: only the story owner can inspect viewers.",
      });
    }

    let query = StoryViewModel.find({ storyId: story._id });
    if (typeof query?.sort === "function") {
      query = query.sort({ viewedAt: -1 });
    }
    if (typeof query?.limit === "function") {
      query = query.limit(MAX_STORY_VIEWERS);
    }

    const viewDocs = (await query).slice(0, MAX_STORY_VIEWERS);
    const totalCount = await StoryViewModel.countDocuments({ storyId: story._id });

    const viewerIds = Array.from(
      new Set(viewDocs.map((v) => v.viewerId?.toString?.()).filter(Boolean))
    );
    let userMap = new Map();
    if (viewerIds.length > 0) {
      let userQuery = UserModel.find({ _id: { $in: viewerIds } });
      if (typeof userQuery?.select === "function") {
        userQuery = userQuery.select("_id fullName profilePic");
      }
      const userDocs = await userQuery;
      for (const u of userDocs || []) {
        userMap.set(u._id.toString(), sanitizePublicUser(u));
      }
    }

    const viewers = viewDocs
      .map((v) => {
        const viewer = userMap.get(v.viewerId?.toString?.());
        if (!viewer) return null;
        return {
          user: viewer,
          viewedAt: new Date(v.viewedAt).toISOString(),
        };
      })
      .filter(Boolean);

    return res.status(200).json({ viewers, totalCount });
  } catch (error) {
    console.error("Error in getStoryViewers controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * DELETE /api/stories/:id
 * Owner only: deletes the Cloudinary asset FIRST, then views, then the story.
 * Emits `story:removed` to accepted friends' rooms.
 */
export const deleteStory = async (req, res, deps = {}) => {
  const {
    StoryModel,
    StoryViewModel,
    cloudinaryClient,
    getFriendIdsFn,
    ioServer,
  } = resolveDeps(deps);

  try {
    const storyId = req.params.id;
    const myId = req.user._id;
    const myIdStr = myId.toString();

    if (!isValidObjectId(storyId)) {
      return res.status(400).json({ message: "Invalid story ID" });
    }

    const story = await StoryModel.findById(storyId);
    if (!story) {
      return res.status(404).json({ message: "Story not found" });
    }

    if (story.userId.toString() !== myIdStr) {
      return res.status(403).json({
        message: "Forbidden: only the story owner can delete this story.",
      });
    }

    // Delete Cloudinary asset first so failures leave the Story intact for retry
    if (story.media?.publicId) {
      const destroyResult = await cloudinaryClient.uploader.destroy(
        story.media.publicId,
        { resource_type: story.media.resourceType || "image" }
      );
      if (
        destroyResult &&
        typeof destroyResult.result === "string" &&
        destroyResult.result !== "ok" &&
        destroyResult.result !== "not found"
      ) {
        console.error(
          "[StoryDelete] Cloudinary destroy returned unexpected result:",
          destroyResult.result
        );
        return res.status(500).json({ message: "Failed to delete story media" });
      }
    }

    await StoryViewModel.deleteMany({ storyId: story._id });
    await StoryModel.deleteOne({ _id: story._id });

    const friendIds = await getFriendIdsFn(myId);
    emitToFriends(
      friendIds,
      "story:removed",
      { userId: myIdStr, storyId: story._id.toString() },
      ioServer,
      myIdStr
    );

    return res.status(200).json({
      message: "Story deleted",
      storyId: story._id.toString(),
    });
  } catch (error) {
    console.error("Error in deleteStory controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};
