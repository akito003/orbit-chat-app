import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";
import { getIceServersController } from "../controllers/call.controller.js";

const router = express.Router();
const iceServersLimiter = createRateLimiter(RATE_LIMITS.ICE_SERVERS);

router.post("/ice-servers", protectRoute, iceServersLimiter, getIceServersController);

export default router;
