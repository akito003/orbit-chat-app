import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
  cancelFriendRequest,
  discoverUsers,
  getFriendRequests,
  getFriends,
  removeFriend,
  respondToFriendRequest,
  sendFriendRequest,
} from "../controllers/friend.controller.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";

const router = express.Router();
const friendRequestLimiter = createRateLimiter(RATE_LIMITS.FRIEND_REQUEST);

router.get("/discover", protectRoute, discoverUsers);
router.get("/requests", protectRoute, getFriendRequests);
router.get("/", protectRoute, getFriends);

router.post(
  "/request/:userId",
  protectRoute,
  friendRequestLimiter,
  sendFriendRequest
);
router.post("/respond/:requestId", protectRoute, respondToFriendRequest);

// Note: /request/:userId must be declared before /:userId
router.delete("/request/:userId", protectRoute, cancelFriendRequest);
router.delete("/:userId", protectRoute, removeFriend);

export default router;
