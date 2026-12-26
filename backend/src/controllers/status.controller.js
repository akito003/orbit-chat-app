import User from "../models/user.model.js";
import Friendship from "../models/friendship.model.js";
import { getAcceptedFriendIds } from "../lib/friendship.js";
import { serializeStatus, validateStatusPayload } from "../lib/status.js";
import { io } from "../lib/socket.js";

function resolveDeps(deps = {}) {
  const FriendshipModel = deps.FriendshipModel || Friendship;
  return {
    UserModel: deps.UserModel || User,
    FriendshipModel,
    getFriendIdsFn:
      deps.getFriendIdsFn ||
      ((userId) => getAcceptedFriendIds(userId, { FriendshipModel })),
    ioServer: deps.ioServer || io,
    now: deps.now || (() => Date.now()),
  };
}

function emitStatusUpdate({ userId, status, friendIds, ioServer }) {
  const payload = { userId, status };
  if (ioServer && typeof ioServer.to === "function") {
    ioServer.to(userId).emit("status:update", payload);
    for (const friendId of friendIds) {
      if (friendId && friendId !== userId) {
        ioServer.to(friendId).emit("status:update", payload);
      }
    }
  }
}

/**
 * PUT /api/status
 * Sets or replaces the authenticated user's status with an expiration time.
 */
export const setStatus = async (req, res, deps = {}) => {
  const { UserModel, getFriendIdsFn, ioServer, now } = resolveDeps(deps);

  try {
    const currentMs = now();
    const validation = validateStatusPayload(req.body, { now: currentMs });
    if (!validation.valid) {
      return res.status(400).json({ message: validation.message });
    }

    const userId = req.user._id;
    const userIdStr = userId.toString();

    const updated = await UserModel.findByIdAndUpdate(
      userId,
      { $set: { status: validation.status } },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ message: "User not found" });
    }

    const serialized = serializeStatus(updated.status || validation.status, {
      isSelf: true,
      now: currentMs,
    });

    const friendIds = await getFriendIdsFn(userId);
    emitStatusUpdate({
      userId: userIdStr,
      status: serialized,
      friendIds: friendIds || [],
      ioServer,
    });

    return res.status(200).json({ status: serialized });
  } catch (error) {
    console.error("Error in setStatus controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};

/**
 * DELETE /api/status
 * Clears the authenticated user's current status.
 */
export const clearStatus = async (req, res, deps = {}) => {
  const { UserModel, getFriendIdsFn, ioServer } = resolveDeps(deps);

  try {
    const userId = req.user._id;
    const userIdStr = userId.toString();

    const updated = await UserModel.findByIdAndUpdate(
      userId,
      { $unset: { status: "" } },
      { new: true }
    );
    if (!updated) {
      return res.status(404).json({ message: "User not found" });
    }

    const friendIds = await getFriendIdsFn(userId);
    emitStatusUpdate({
      userId: userIdStr,
      status: null,
      friendIds: friendIds || [],
      ioServer,
    });

    return res.status(200).json({ status: null });
  } catch (error) {
    console.error("Error in clearStatus controller:", error.message);
    return res.status(500).json({ message: "Internal server error" });
  }
};
