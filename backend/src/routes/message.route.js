import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
  getUsersForSidebar,
  searchUsers,
  getMessages,
  sendMessage,
} from "../controllers/message.controller.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";

const router = express.Router();
const sendMessageLimiter = createRateLimiter(RATE_LIMITS.SEND_MESSAGE);

router.get("/users", protectRoute, getUsersForSidebar);
router.get("/search", protectRoute, searchUsers);
router.get("/:id", protectRoute, getMessages);
router.post("/send/:id", protectRoute, sendMessageLimiter, sendMessage);

export default router;
