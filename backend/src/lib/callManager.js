import crypto from "crypto";
import mongoose from "mongoose";
import { areUsersFriends } from "./friendship.js";
import Message from "../models/message.model.js";
import { DEFAULT_USER_DISPLAY_NAME } from "../config/brand.js";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
export const CALL_RING_TIMEOUT_MS = 30 * 1000;
export const CALL_INVITE_RATE_LIMIT = 10;
export const CALL_INVITE_WINDOW_MS = 60 * 1000;
export const MAX_CALL_SIGNAL_BYTES = 16 * 1024;
const MAX_RECORDED_CALL_IDS = 5000;
const ALLOWED_CALL_MODES = new Set(["audio", "video"]);

function isValidObjectId(id) {
  return (
    typeof id === "string" &&
    OBJECT_ID_REGEX.test(id) &&
    mongoose.Types.ObjectId.isValid(id)
  );
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function emitCallError(socket, code, message) {
  if (socket && typeof socket.emit === "function") {
    socket.emit("call:error", { code, message });
  }
}

/**
 * In-memory 1:1 WebRTC signaling manager over Socket.IO.
 * Relays signaling between authenticated accepted friends without handling media.
 */
export function createCallManager(
  ioServer,
  socketMap,
  {
    areFriends = areUsersFriends,
    ringTimeoutMs = CALL_RING_TIMEOUT_MS,
    inviteLimit = CALL_INVITE_RATE_LIMIT,
    inviteWindowMs = CALL_INVITE_WINDOW_MS,
    maxSignalBytes = MAX_CALL_SIGNAL_BYTES,
    maxRateLimitEntries = 10_000,
    cleanupIntervalMs = 5 * 60 * 1000,
    now = () => Date.now(),
    generateCallId = () => crypto.randomUUID(),
    MessageModel,
    recordCallMessage,
  } = {}
) {
  const hasInjectedMessageModel = MessageModel !== undefined;
  const ResolvedMessageModel = hasInjectedMessageModel ? MessageModel : Message;

  // Map<callId, { callId, callerId, calleeId, mode, status, createdAt, acceptedAt, ringTimer }>
  const activeCalls = new Map();
  // Map<userId, callId>
  const userActiveCall = new Map();
  // Map<userId, { count, resetAt }>
  const inviteAttempts = new Map();
  // Bounded Set<callId> to ensure each call outcome is recorded at most once
  const recordedCallIds = new Set();

  function markCallRecorded(callId) {
    if (!callId || recordedCallIds.has(callId)) return false;
    recordedCallIds.add(callId);
    while (recordedCallIds.size > MAX_RECORDED_CALL_IDS) {
      const oldest = recordedCallIds.values().next().value;
      if (oldest === undefined) break;
      recordedCallIds.delete(oldest);
    }
    return true;
  }

  function computeDurationSeconds(call, endedAtMs = now()) {
    if (!call || call.acceptedAt == null) return 0;
    return Math.max(0, Math.floor((endedAtMs - call.acceptedAt) / 1000));
  }

  function recordCallOutcome(call, status) {
    if (!call || !call.callId || !status) return Promise.resolve(null);
    if (!markCallRecorded(call.callId)) return Promise.resolve(null);

    const durationSeconds =
      status === "completed" ? computeDurationSeconds(call, now()) : 0;

    const payload = {
      senderId: call.callerId,
      receiverId: call.calleeId,
      type: "call",
      callId: call.callId,
      call: {
        mode: call.mode || "audio",
        status,
        durationSeconds,
      },
      receiptsTracked: false,
    };

    const persist = async () => {
      let savedMessage = null;
      if (typeof recordCallMessage === "function") {
        savedMessage = await recordCallMessage(payload);
      } else {
        if (!ResolvedMessageModel) return null;
        if (!hasInjectedMessageModel && mongoose.connection?.readyState !== 1) {
          return null;
        }
        try {
          if (typeof ResolvedMessageModel.create === "function") {
            savedMessage = await ResolvedMessageModel.create(payload);
          } else {
            const doc = new ResolvedMessageModel(payload);
            savedMessage = await doc.save();
          }
        } catch (err) {
          if (err?.code === 11000) {
            // Already persisted by another call path or instance
            return null;
          }
          throw err;
        }
      }

      if (!savedMessage) return null;
      ioServer.to(call.callerId).emit("newMessage", savedMessage);
      ioServer.to(call.calleeId).emit("newMessage", savedMessage);
      return savedMessage;
    };

    return persist().catch((err) => {
      console.error("Error recording call history message:", err?.message || "Unknown error");
      return null;
    });
  }

  function pruneExpiredRateLimits(currentMs = now()) {
    for (const [uid, entry] of inviteAttempts.entries()) {
      if (currentMs > entry.resetAt) {
        inviteAttempts.delete(uid);
      }
    }
  }

  let cleanupTimer = null;
  if (cleanupIntervalMs > 0) {
    cleanupTimer = setInterval(() => {
      pruneExpiredRateLimits(now());
    }, cleanupIntervalMs);
    if (typeof cleanupTimer.unref === "function") {
      cleanupTimer.unref();
    }
  }

  function checkInviteRateLimit(userId) {
    const currentMs = now();
    if (inviteAttempts.size > 100) {
      pruneExpiredRateLimits(currentMs);
    }

    const existing = inviteAttempts.get(userId);
    if (!existing || currentMs > existing.resetAt) {
      if (inviteAttempts.size >= maxRateLimitEntries) {
        pruneExpiredRateLimits(currentMs);
        while (inviteAttempts.size >= maxRateLimitEntries) {
          const oldestKey = inviteAttempts.keys().next().value;
          if (oldestKey === undefined) break;
          inviteAttempts.delete(oldestKey);
        }
      }
      inviteAttempts.set(userId, { count: 1, resetAt: currentMs + inviteWindowMs });
      return true;
    }

    if (existing.count >= inviteLimit) {
      return false;
    }

    existing.count += 1;
    return true;
  }

  function emitToUserOtherSockets(userId, excludeSocketId, event, payload) {
    const sockets = socketMap?.get?.(userId);
    if (!sockets || sockets.size === 0) return;
    for (const sid of sockets) {
      if (sid !== excludeSocketId) {
        ioServer.to(sid).emit(event, payload);
      }
    }
  }

  function cleanupCall(callId) {
    const call = activeCalls.get(callId);
    if (!call) return null;

    if (call.ringTimer) {
      clearTimeout(call.ringTimer);
      call.ringTimer = null;
    }

    activeCalls.delete(callId);
    if (userActiveCall.get(call.callerId) === callId) {
      userActiveCall.delete(call.callerId);
    }
    if (userActiveCall.get(call.calleeId) === callId) {
      userActiveCall.delete(call.calleeId);
    }

    return call;
  }

  function handleRingTimeout(callId) {
    const call = activeCalls.get(callId);
    if (!call || call.status !== "ringing") return;

    cleanupCall(callId);
    recordCallOutcome(call, "missed");
    ioServer.to(call.callerId).emit("call:ended", { callId, reason: "missed" });
    ioServer.to(call.calleeId).emit("call:ended", { callId, reason: "missed" });
  }

  async function handleInvite(socket, payload) {
    const callerId = socket.userId?.toString?.();
    if (!callerId) return;

    if (!isPlainObject(payload)) {
      emitCallError(socket, "INVALID_PAYLOAD", "Invalid call invite payload");
      return;
    }

    const { toUserId, mode } = payload;

    if (!ALLOWED_CALL_MODES.has(mode)) {
      emitCallError(socket, "INVALID_MODE", "Only audio and video calls are supported");
      return;
    }

    if (!isValidObjectId(toUserId) || toUserId === callerId) {
      emitCallError(socket, "INVALID_TARGET", "Invalid call recipient");
      return;
    }

    if (!checkInviteRateLimit(callerId)) {
      emitCallError(
        socket,
        "RATE_LIMITED",
        "Too many call invites. Please wait a minute before trying again."
      );
      return;
    }

    const calleeId = toUserId;

    let allowed = false;
    try {
      allowed = Boolean(await areFriends(callerId, calleeId));
    } catch {
      allowed = false;
    }

    if (!socket.connected) return;

    if (!allowed) {
      socket.emit("call:unavailable", { reason: "not_friends" });
      return;
    }

    if (userActiveCall.has(callerId)) {
      socket.emit("call:unavailable", { reason: "busy" });
      return;
    }

    const calleeSockets = socketMap?.get?.(calleeId);
    if (!calleeSockets || calleeSockets.size === 0) {
      socket.emit("call:unavailable", { reason: "offline" });
      return;
    }

    if (userActiveCall.has(calleeId)) {
      socket.emit("call:unavailable", { reason: "busy" });
      return;
    }

    const callId = generateCallId();
    const ringTimer = setTimeout(() => {
      handleRingTimeout(callId);
    }, ringTimeoutMs);
    if (typeof ringTimer.unref === "function") {
      ringTimer.unref();
    }

    activeCalls.set(callId, {
      callId,
      callerId,
      calleeId,
      mode,
      status: "ringing",
      createdAt: now(),
      acceptedAt: null,
      ringTimer,
    });
    userActiveCall.set(callerId, callId);
    userActiveCall.set(calleeId, callId);

    const from = {
      _id: callerId,
      fullName: socket.user?.fullName || DEFAULT_USER_DISPLAY_NAME,
      profilePic: socket.user?.profilePic || "",
    };

    ioServer.to(calleeId).emit("call:incoming", {
      callId,
      mode,
      from,
    });
    socket.emit("call:ringing", { callId });
  }

  function handleAccept(socket, payload) {
    const userId = socket.userId?.toString?.();
    if (!userId || !isPlainObject(payload) || typeof payload.callId !== "string" || !payload.callId) {
      emitCallError(socket, "INVALID_PAYLOAD", "Invalid call accept payload");
      return;
    }

    const { callId } = payload;
    const call = activeCalls.get(callId);
    if (!call) {
      emitCallError(socket, "CALL_NOT_FOUND", "Call no longer exists");
      return;
    }

    if (call.calleeId !== userId || call.status !== "ringing") {
      emitCallError(socket, "FORBIDDEN", "Cannot accept this call");
      return;
    }

    if (call.ringTimer) {
      clearTimeout(call.ringTimer);
      call.ringTimer = null;
    }
    call.status = "active";
    call.acceptedAt = now();

    ioServer.to(call.callerId).emit("call:accepted", { callId });
    emitToUserOtherSockets(call.calleeId, socket.id, "call:handled", { callId });
  }

  function handleReject(socket, payload) {
    const userId = socket.userId?.toString?.();
    if (!userId || !isPlainObject(payload) || typeof payload.callId !== "string" || !payload.callId) {
      emitCallError(socket, "INVALID_PAYLOAD", "Invalid call reject payload");
      return;
    }

    const { callId } = payload;
    const call = activeCalls.get(callId);
    if (!call) {
      emitCallError(socket, "CALL_NOT_FOUND", "Call no longer exists");
      return;
    }

    if (call.calleeId !== userId || call.status !== "ringing") {
      emitCallError(socket, "FORBIDDEN", "Cannot reject this call");
      return;
    }

    cleanupCall(callId);
    recordCallOutcome(call, "rejected");
    ioServer.to(call.callerId).emit("call:rejected", { callId });
    emitToUserOtherSockets(call.calleeId, socket.id, "call:handled", { callId });
  }

  function handleCancel(socket, payload) {
    const userId = socket.userId?.toString?.();
    if (!userId || !isPlainObject(payload) || typeof payload.callId !== "string" || !payload.callId) {
      emitCallError(socket, "INVALID_PAYLOAD", "Invalid call cancel payload");
      return;
    }

    const { callId } = payload;
    const call = activeCalls.get(callId);
    if (!call) {
      emitCallError(socket, "CALL_NOT_FOUND", "Call no longer exists");
      return;
    }

    if (call.callerId !== userId || call.status !== "ringing") {
      emitCallError(socket, "FORBIDDEN", "Cannot cancel this call");
      return;
    }

    cleanupCall(callId);
    recordCallOutcome(call, "cancelled");
    ioServer.to(call.calleeId).emit("call:cancelled", { callId });
  }

  function handleEnd(socket, payload) {
    const userId = socket.userId?.toString?.();
    if (!userId || !isPlainObject(payload) || typeof payload.callId !== "string" || !payload.callId) {
      emitCallError(socket, "INVALID_PAYLOAD", "Invalid call end payload");
      return;
    }

    const { callId } = payload;
    const call = activeCalls.get(callId);
    if (!call) {
      emitCallError(socket, "CALL_NOT_FOUND", "Call no longer exists");
      return;
    }

    if (userId !== call.callerId && userId !== call.calleeId) {
      emitCallError(socket, "FORBIDDEN", "Not a participant in this call");
      return;
    }

    const otherUserId = userId === call.callerId ? call.calleeId : call.callerId;
    const outcomeStatus =
      call.acceptedAt != null
        ? "completed"
        : userId === call.callerId
        ? "cancelled"
        : "rejected";
    cleanupCall(callId);
    recordCallOutcome(call, outcomeStatus);
    ioServer.to(otherUserId).emit("call:ended", { callId, reason: "hangup" });
  }

  function handleSignal(socket, payload) {
    const userId = socket.userId?.toString?.();
    if (!userId || !isPlainObject(payload) || typeof payload.callId !== "string" || !payload.callId) {
      emitCallError(socket, "INVALID_SIGNAL", "Invalid call signal payload");
      return;
    }

    const { callId, data } = payload;
    if (!isPlainObject(data)) {
      emitCallError(socket, "INVALID_SIGNAL", "Signal data must be a plain object");
      return;
    }

    let serializedBytes = 0;
    try {
      serializedBytes = Buffer.byteLength(JSON.stringify(data), "utf8");
    } catch {
      emitCallError(socket, "INVALID_SIGNAL", "Signal data is not serializable");
      return;
    }

    if (serializedBytes > maxSignalBytes) {
      emitCallError(socket, "SIGNAL_TOO_LARGE", "Signal payload exceeds 16 KB limit");
      return;
    }

    const call = activeCalls.get(callId);
    if (!call || (call.status !== "ringing" && call.status !== "active")) {
      emitCallError(socket, "CALL_NOT_FOUND", "No active or ringing call found");
      return;
    }

    if (userId !== call.callerId && userId !== call.calleeId) {
      emitCallError(socket, "FORBIDDEN", "Not a participant in this call");
      return;
    }

    const otherUserId = userId === call.callerId ? call.calleeId : call.callerId;
    ioServer.to(otherUserId).emit("call:signal", { callId, data });
  }

  function handleUserLastDisconnect(userId) {
    const uid = userId?.toString?.();
    if (!uid) return;

    const callId = userActiveCall.get(uid);
    if (!callId) return;

    const call = cleanupCall(callId);
    if (!call) return;

    const otherUserId = uid === call.callerId ? call.calleeId : call.callerId;
    const outcomeStatus =
      call.acceptedAt != null
        ? "completed"
        : uid === call.callerId
        ? "cancelled"
        : "missed";
    recordCallOutcome(call, outcomeStatus);
    ioServer.to(otherUserId).emit("call:ended", {
      callId,
      reason: "disconnected",
    });
  }

  function endCallBetween(userIdA, userIdB, reason = "unfriended") {
    const a = userIdA?.toString?.();
    const b = userIdB?.toString?.();
    if (!a || !b || a === b) return null;

    const callId = userActiveCall.get(a);
    if (!callId || userActiveCall.get(b) !== callId) {
      return null;
    }

    const call = activeCalls.get(callId);
    if (!call) {
      if (userActiveCall.get(a) === callId) userActiveCall.delete(a);
      if (userActiveCall.get(b) === callId) userActiveCall.delete(b);
      return null;
    }

    const matchesPair =
      (call.callerId === a && call.calleeId === b) ||
      (call.callerId === b && call.calleeId === a);
    if (!matchesPair) return null;

    cleanupCall(callId);
    const outcomeStatus = call.acceptedAt != null ? "completed" : "cancelled";
    recordCallOutcome(call, outcomeStatus);
    ioServer.to(call.callerId).emit("call:ended", { callId, reason });
    ioServer.to(call.calleeId).emit("call:ended", { callId, reason });
    return callId;
  }

  function attachSocketHandlers(socket) {
    socket.on("call:invite", (payload) => {
      Promise.resolve(handleInvite(socket, payload)).catch((err) => {
        console.error("Error in call:invite handler:", err?.message || "Unknown error");
        emitCallError(socket, "INTERNAL_ERROR", "Unable to initiate call");
      });
    });

    socket.on("call:accept", (payload) => handleAccept(socket, payload));
    socket.on("call:reject", (payload) => handleReject(socket, payload));
    socket.on("call:cancel", (payload) => handleCancel(socket, payload));
    socket.on("call:end", (payload) => handleEnd(socket, payload));
    socket.on("call:signal", (payload) => handleSignal(socket, payload));
  }

  function destroy() {
    if (cleanupTimer) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
    for (const callId of Array.from(activeCalls.keys())) {
      cleanupCall(callId);
    }
    inviteAttempts.clear();
    recordedCallIds.clear();
  }

  return {
    attachSocketHandlers,
    handleUserLastDisconnect,
    endCallBetween,
    pruneExpiredRateLimits,
    destroy,
    _state: { activeCalls, userActiveCall, inviteAttempts, recordedCallIds },
  };
}
