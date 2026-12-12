import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
  chatWithAi,
  getAiHistory,
  clearAiHistory,
  getAiStatus,
} from "../controllers/ai.controller.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";

const router = express.Router();
const aiChatMinuteLimiter = createRateLimiter(RATE_LIMITS.AI_CHAT_MINUTE);
const aiChatDayLimiter = createRateLimiter(RATE_LIMITS.AI_CHAT_DAY);

router.post(
  "/chat",
  protectRoute,
  aiChatMinuteLimiter,
  aiChatDayLimiter,
  chatWithAi
);
router.get("/history", protectRoute, getAiHistory);
router.delete("/history", protectRoute, clearAiHistory);
router.get("/status", protectRoute, getAiStatus);

export default router;
