import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";
import {
  createStory,
  deleteStory,
  getStoryFeed,
  getStoryViewers,
  viewStory,
} from "../controllers/story.controller.js";

const router = express.Router();

const createStoryLimiter = createRateLimiter(RATE_LIMITS.STORY_CREATE);
const readStoryLimiter = createRateLimiter(RATE_LIMITS.STORY_READ);
const viewStoryLimiter = createRateLimiter(RATE_LIMITS.STORY_VIEW);
const deleteStoryLimiter = createRateLimiter(RATE_LIMITS.STORY_DELETE);

router.post("/", protectRoute, createStoryLimiter, createStory);
router.get("/feed", protectRoute, readStoryLimiter, getStoryFeed);
router.post("/:id/view", protectRoute, viewStoryLimiter, viewStory);
router.get("/:id/viewers", protectRoute, readStoryLimiter, getStoryViewers);
router.delete("/:id", protectRoute, deleteStoryLimiter, deleteStory);

export default router;
