import express from "express";
import {
  logout,
  updateProfile,
  checkAuth,
  migrateLegacyLogin,
} from "../controllers/auth.controller.js";
import { protectRoute } from "../middleware/auth.middleware.js";
import {
  createMigrateRateLimiter,
  createRateLimiter,
} from "../middleware/rateLimit.middleware.js";
import { RATE_LIMITS } from "../config/rateLimits.config.js";

const router = express.Router();
const migrateRateLimiter = createMigrateRateLimiter();
const updateProfileLimiter = createRateLimiter(RATE_LIMITS.UPDATE_PROFILE);
const updateProfileJsonParser = express.json({ limit: "4mb" });

router.get("/check", protectRoute, checkAuth);
router.put(
  "/update-profile",
  protectRoute,
  updateProfileLimiter,
  updateProfileJsonParser,
  updateProfile
);
router.post("/logout", protectRoute, logout);
router.post("/migrate-login", migrateRateLimiter, migrateLegacyLogin);

export default router;
