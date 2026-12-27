import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";
import { clearStatus, setStatus } from "../controllers/status.controller.js";

const router = express.Router();
const statusLimiter = createRateLimiter(RATE_LIMITS.UPDATE_STATUS);

router.put("/", protectRoute, statusLimiter, setStatus);
router.delete("/", protectRoute, statusLimiter, clearStatus);

export default router;
