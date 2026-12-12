import express from "express";
import { protectRoute } from "../middleware/auth.middleware.js";
import { createUploadSignature } from "../controllers/media.controller.js";
import { createRateLimiter } from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";

const router = express.Router();
const mediaSignatureLimiter = createRateLimiter(RATE_LIMITS.MEDIA_SIGNATURE);

router.post(
  "/signature",
  protectRoute,
  mediaSignatureLimiter,
  createUploadSignature
);

export default router;
