import User from "../models/user.model.js";
import Message, { MAX_MESSAGE_TEXT_LENGTH } from "../models/message.model.js";
import Friendship from "../models/friendship.model.js";
import { getReceiverSocketIds, io } from "../lib/socket.js";
import {
  areUsersFriends,
  canUsersReadConversation,
  getAcceptedFriendIds,
  isValidObjectId,
  sanitizePublicUser,
} from "../lib/friendship.js";
import { serializeStatus } from "../lib/status.js";
import {
  markUploadConsumed,
  releaseUploadLock,
  verifyAndClaimMessageUpload,
} from "./media.controller.js";

const DEFAULT_MESSAGES_LIMIT = 30;
const MAX_MESSAGES_LIMIT = 100;
const SIDEBAR_CONVERSATION_LIMIT = 100;
const STRICT_ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:?\d{2})?)?$/;

function parseLimitParam(rawLimit) {
  if (rawLimit === undefined) {
    return { valid: true, value: DEFAULT_MESSAGES_LIMIT };
  }
  const str = String(rawLimit).trim();
  if (!/^\d+$/.test(str)) {
    return { valid: false, error: "Invalid limit parameter; must be an integer between 1 and 100" };
  }
  const parsed = Number.parseInt(str, 10);
  if (parsed < 1 || parsed > MAX_MESSAGES_LIMIT) {
    return { valid: false, error: "Invalid limit parameter; must be between 1 and 100" };
  }
  return { valid: true, value: parsed };
}

function parseCursorParam(rawCursor, paramName) {
  if (rawCursor === undefined) {
    return { present: false, valid: true };
  }
  if (typeof rawCursor !== "string" || !rawCursor.trim()) {
    return { present: true, valid: false, error: `Invalid ${paramName} cursor parameter` };
  }
  const trimmed = rawCursor.trim();
  if (isValidObjectId(trimmed)) {
    return { present: true, valid: true, kind: "id", value: trimmed };
  }
  if (STRICT_ISO_DATE_REGEX.test(trimmed)) {
    const parsedDate = new Date(trimmed);
    if (!Number.isNaN(parsedDate.getTime())) {
      return { present: true, valid: true, kind: "date", value: parsedDate };
    }
  }
  return { present: true, valid: false, error: `Invalid ${paramName} cursor; must be a message ID or ISO date` };
}

/**
 * GET /api/messages/users
 * Returns up to SIDEBAR_CONVERSATION_LIMIT most recently active peers with existing
 * Message history, sorted by latest message activity descending.
 */
export const getUsersForSidebar = async (req, res, deps = {}) => {
  const {
    UserModel = User,
    MessageModel = Message,
    FriendshipModel = Friendship,
    getFriendIds = (uid) => getAcceptedFriendIds(uid, { FriendshipModel }),
    now = () => Date.now(),
  } = deps;

  try {
    const loggedInUserId = req.user._id;

    // 1. Both $match.$or branches are backed by compound indexes on (senderId, receiverId, createdAt)
    // and (receiverId, senderId, createdAt); final $sort + $limit bounds peer profiles queried.
    const latestMessages = await MessageModel.aggregate([
      {
        $match: {
          $or: [
            { senderId: loggedInUserId },
            { receiverId: loggedInUserId },
          ],
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: {
            $cond: [
              { $eq: ["$senderId", loggedInUserId] },
              "$receiverId",
              "$senderId",
            ],
          },
          lastMessage: { $first: "$$ROOT" },
        },
      },
      { $sort: { "lastMessage.createdAt": -1 } },
      { $limit: SIDEBAR_CONVERSATION_LIMIT },
    ]);

    if (!latestMessages || latestMessages.length === 0) {
      return res.status(200).json([]);
    }

    const lastMessageMap = new Map();
    const peerIds = [];
    latestMessages.forEach((item) => {
      if (item._id && item._id.toString() !== loggedInUserId.toString()) {
        const peerIdStr = item._id.toString();
        peerIds.push(item._id);
        lastMessageMap.set(peerIdStr, item.lastMessage);
      }
    });

    if (peerIds.length === 0) {
      return res.status(200).json([]);
    }

    // 2. Load public profiles ONLY for users with message history
    let userQuery = UserModel.find({ _id: { $in: peerIds } });
    if (typeof userQuery?.select === "function") {
      userQuery = userQuery.select("_id fullName profilePic status");
    }
    const conversationUsers = await userQuery;

    // Look up accepted friends only when at least one peer has a status stored
    const anyHasStatus = conversationUsers.some((u) => Boolean(u?.status));
    const friendIdSet = anyHasStatus ? await getFriendIds(loggedInUserId) : new Set();
    const currentMs = now();

    const usersWithLastMessage = conversationUsers.map((user) => {
      const peerIdStr = user._id.toString();
      return sanitizePublicUser(user, {
        lastMessage: lastMessageMap.get(peerIdStr) || null,
        status: serializeStatus(user.status, {
          isFriend: Boolean(friendIdSet?.has?.(peerIdStr)),
          now: currentMs,
        }),
      });
    });

    // Sort: most recently active conversations first
    usersWithLastMessage.sort((a, b) => {
      const timeA = a.lastMessage?.createdAt
        ? new Date(a.lastMessage.createdAt).getTime()
        : 0;
      const timeB = b.lastMessage?.createdAt
        ? new Date(b.lastMessage.createdAt).getTime()
        : 0;

      if (timeA !== timeB) {
        return timeB - timeA;
      }
      return (a.fullName || "").localeCompare(b.fullName || "");
    });

    return res.status(200).json(usersWithLastMessage);
  } catch (error) {
    console.error("Error in getUsersForSidebar controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * @deprecated Kept for backwards compatibility and friend-system test coverage; prefer GET /api/friends/discover.
 * GET /api/messages/search?query=<search>
 * Searches only among accepted friends (use GET /api/friends/discover to discover people).
 */
export const searchUsers = async (req, res, deps = {}) => {
  const {
    UserModel = User,
    FriendshipModel = Friendship,
    getFriendIds = (uid) => getAcceptedFriendIds(uid, { FriendshipModel }),
    now = () => Date.now(),
  } = deps;

  try {
    const loggedInUserId = req.user._id;
    const { query } = req.query;

    if (!query || typeof query !== "string" || !query.trim()) {
      return res.status(200).json([]);
    }

    const friendIdSet = await getFriendIds(loggedInUserId);
    if (!friendIdSet || friendIdSet.size === 0) {
      return res.status(200).json([]);
    }

    // Sanitize regex special characters to prevent ReDoS / regex injection
    const sanitizedQuery = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    let dbQuery = UserModel.find({
      _id: { $in: Array.from(friendIdSet) },
      fullName: { $regex: sanitizedQuery, $options: "i" },
    });
    if (typeof dbQuery?.select === "function") {
      dbQuery = dbQuery.select("_id fullName profilePic status");
    }
    if (typeof dbQuery?.limit === "function") {
      dbQuery = dbQuery.limit(20);
    }

    const currentMs = now();
    const users = (await dbQuery).slice(0, 20).map((u) =>
      sanitizePublicUser(u, {
        status: serializeStatus(u.status, { isFriend: true, now: currentMs }),
      })
    );
    return res.status(200).json(users);
  } catch (error) {
    console.error("Error in searchUsers controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const getMessages = async (req, res, deps = {}) => {
  const {
    MessageModel = Message,
    FriendshipModel = Friendship,
    canReadConversation = canUsersReadConversation,
  } = deps;

  try {
    const { id: userToChatId } = req.params;
    const myId = req.user._id;
    const { limit: rawLimit, before: rawBefore, after: rawAfter } = req.query || {};

    if (!isValidObjectId(userToChatId) || userToChatId.toString() === myId.toString()) {
      return res.status(400).json({ message: "Invalid conversation user ID" });
    }

    const limitResult = parseLimitParam(rawLimit);
    if (!limitResult.valid) {
      return res.status(400).json({ message: limitResult.error });
    }
    const limit = limitResult.value;

    const beforeCursor = parseCursorParam(rawBefore, "before");
    if (!beforeCursor.valid) {
      return res.status(400).json({ message: beforeCursor.error });
    }

    const afterCursor = parseCursorParam(rawAfter, "after");
    if (!afterCursor.valid) {
      return res.status(400).json({ message: afterCursor.error });
    }

    if (beforeCursor.present && afterCursor.present) {
      return res.status(400).json({ message: "Cannot specify both before and after cursors" });
    }

    const access = await canReadConversation(myId, userToChatId, {
      FriendshipModel,
      MessageModel,
    });

    if (!access.allowed) {
      return res.status(403).json({
        message: "Forbidden: you can only view conversations with friends or existing message history",
      });
    }

    const conversationOr = [
      { senderId: myId, receiverId: userToChatId },
      { senderId: userToChatId, receiverId: myId },
    ];

    const isAfterMode = afterCursor.present;
    const activeCursor = isAfterMode ? afterCursor : beforeCursor;
    const filterConditions = [{ $or: conversationOr }];

    if (activeCursor.present) {
      if (activeCursor.kind === "id") {
        const cursorDoc = await MessageModel.findOne({
          _id: activeCursor.value,
          $or: conversationOr,
        });
        if (!cursorDoc) {
          return res.status(400).json({ message: "Invalid cursor: message not found in conversation" });
        }
        const cursorDate = new Date(cursorDoc.createdAt);
        const op = isAfterMode ? "$gt" : "$lt";
        filterConditions.push({
          $or: [
            { createdAt: { [op]: cursorDate } },
            { createdAt: cursorDate, _id: { [op]: cursorDoc._id } },
          ],
        });
      } else {
        const op = isAfterMode ? "$gt" : "$lt";
        filterConditions.push({ createdAt: { [op]: activeCursor.value } });
      }
    }

    const mongoFilter =
      filterConditions.length === 1 ? filterConditions[0] : { $and: filterConditions };
    const sortDirection = isAfterMode ? 1 : -1;

    let query = MessageModel.find(mongoFilter);
    if (typeof query?.sort === "function") {
      query = query.sort({ createdAt: sortDirection, _id: sortDirection });
    }
    if (typeof query?.limit === "function") {
      query = query.limit(limit + 1);
    }

    const fetchedDocs = await query;
    const rawSlice = Array.isArray(fetchedDocs) ? fetchedDocs : [];
    const hasMore = rawSlice.length > limit;
    const boundedDocs = hasMore ? rawSlice.slice(0, limit) : rawSlice;
    const messages = isAfterMode ? boundedDocs : [...boundedDocs].reverse();

    let nextCursor = null;
    if (hasMore && messages.length > 0) {
      nextCursor = isAfterMode
        ? messages[messages.length - 1]._id.toString()
        : messages[0]._id.toString();
    }

    return res.status(200).json({
      messages,
      hasMore,
      nextCursor,
    });
  } catch (error) {
    console.error("Error in getMessages controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const sendMessage = async (req, res, deps = {}) => {
  const {
    MessageModel = Message,
    FriendshipModel = Friendship,
    MediaUploadModel,
    cloudinaryClient,
    areFriends = (userA, userB) => areUsersFriends(userA, userB, { FriendshipModel }),
    verifyUpload = verifyAndClaimMessageUpload,
    markConsumed = markUploadConsumed,
    releaseLock = releaseUploadLock,
    getSocketIdsFn = getReceiverSocketIds,
    ioServer = io,
    createMessageDoc = (data) => new MessageModel(data),
    now,
  } = deps;

  let claimedUploadRecord = null;

  try {
    const { id: receiverId } = req.params;
    const senderId = req.user._id;
    const { text, image, video, media } = req.body || {};
    const clientSocketId = req.headers?.["x-socket-id"];

    if (!isValidObjectId(receiverId) || receiverId.toString() === senderId.toString()) {
      return res.status(400).json({ message: "Invalid recipient ID" });
    }

    const friends = await areFriends(senderId, receiverId);
    if (!friends) {
      return res.status(403).json({
        message: "Forbidden: you can only send messages to accepted friends",
      });
    }

    if (
      (image !== undefined && image !== null) ||
      (video !== undefined && video !== null)
    ) {
      return res.status(400).json({
        message: "Direct Base64 or raw media URLs are not accepted. Use signed media upload.",
      });
    }

    if (text !== undefined && text !== null && typeof text !== "string") {
      return res.status(400).json({
        message: "Message text must be a string.",
      });
    }

    const trimmedText = typeof text === "string" ? text.trim() : "";

    if (!trimmedText && !media) {
      return res.status(400).json({
        message: "Message text or verified media attachment is required.",
      });
    }

    if (trimmedText.length > MAX_MESSAGE_TEXT_LENGTH) {
      return res.status(400).json({
        message: `Message cannot exceed ${MAX_MESSAGE_TEXT_LENGTH} characters.`,
      });
    }

    let imageUrl;
    let videoUrl;
    if (media) {
      const verification = await verifyUpload({
        media,
        userId: senderId,
        receiverId,
        text: trimmedText,
        deps: {
          ...(MediaUploadModel ? { MediaUploadModel } : {}),
          MessageModel,
          FriendshipModel,
          areFriends,
          ...(cloudinaryClient ? { cloudinaryClient } : {}),
          ...(now ? { now } : {}),
        },
      });

      if (verification.existingMessage) {
        return res.status(200).json(verification.existingMessage);
      }

      if (verification.resourceType === "video") {
        videoUrl = verification.secureUrl;
      } else {
        imageUrl = verification.secureUrl;
      }
      claimedUploadRecord = verification.uploadRecord;
    }

    const newMessage = createMessageDoc({
      senderId,
      receiverId,
      text: trimmedText || undefined,
      image: imageUrl,
      video: videoUrl,
      uploadId: claimedUploadRecord?.uploadId,
      receiptsTracked: true,
    });

    await newMessage.save();

    if (claimedUploadRecord) {
      try {
        await markConsumed(claimedUploadRecord._id, newMessage._id, {
          ...(MediaUploadModel ? { MediaUploadModel } : {}),
          ...(now ? { now } : {}),
        });
      } catch (consumeErr) {
        // Message is already persisted; log without failing or duplicating
        console.error(
          "Error marking MediaUpload consumed after Message.save():",
          consumeErr.message
        );
      }
      claimedUploadRecord = null;
    }

    // 1. Real-time delivery to all active sockets of the recipient
    const receiverSocketIds = getSocketIdsFn(receiverId);
    if (receiverSocketIds.length > 0) {
      receiverSocketIds.forEach((socketId) => {
        ioServer.to(socketId).emit("newMessage", newMessage);
      });
    }

    // 2. Real-time delivery to sender's OTHER active sockets (multi-tab synchronization)
    const senderSocketIds = getSocketIdsFn(senderId);
    if (senderSocketIds.length > 0) {
      senderSocketIds.forEach((socketId) => {
        // Do not re-emit back to the exact socket that sent the HTTP request (it receives it via HTTP response)
        if (!clientSocketId || socketId !== clientSocketId) {
          ioServer.to(socketId).emit("newMessage", newMessage);
        }
      });
    }

    return res.status(201).json(newMessage);
  } catch (error) {
    if (claimedUploadRecord) {
      try {
        await releaseLock(claimedUploadRecord._id, {
          ...(MediaUploadModel ? { MediaUploadModel } : {}),
          MessageModel,
        });
      } catch (releaseErr) {
        console.error("Error releasing upload lock:", releaseErr.message);
      }
    }

    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }

    console.error("Error in sendMessage controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};
