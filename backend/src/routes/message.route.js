import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
  getUsersForSidebar,
  searchUsers,
  getMessages,
  sendMessage,
  deleteMessage,
} from "../controllers/message.controller.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";

const router = express.Router();
const sendMessageLimiter = createRateLimiter(RATE_LIMITS.SEND_MESSAGE);
const deleteMessageLimiter = createRateLimiter(RATE_LIMITS.DELETE_MESSAGE);

router.get("/users", protectRoute, getUsersForSidebar);
router.get("/search", protectRoute, searchUsers);
router.get("/:id", protectRoute, getMessages);
router.post("/send/:id", protectRoute, sendMessageLimiter, sendMessage);
router.delete("/:messageId", protectRoute, deleteMessageLimiter, deleteMessage);

export default router;
