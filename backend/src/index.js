import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { clerkMiddleware } from "@clerk/express";

import { connectDB } from "./lib/db.js";
import { app, callManager, io, server } from "./lib/socket.js";
import { createGracefulShutdown } from "./lib/shutdown.js";
import {
  getTrustProxySetting,
  parseCorsOrigins,
} from "./config/security.config.js";
import authRoutes from "./routes/auth.route.js";
import messageRoutes from "./routes/message.route.js";
import aiRoutes from "./routes/ai.route.js";
import mediaRoutes from "./routes/media.route.js";
import friendRoutes from "./routes/friend.route.js";
import callRoutes from "./routes/call.route.js";
import statusRoutes from "./routes/status.route.js";
import storyRoutes from "./routes/story.route.js";
import { startMediaCleanupScheduler } from "./services/mediaCleanup.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 5001;

const trustProxy = getTrustProxySetting();
if (trustProxy !== false) {
  app.set("trust proxy", trustProxy);
}

// Security headers (keep CSP/COEP relaxed so Clerk & Cloudinary assets load properly)
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  })
);

// Route-scoped JSON body limit: global default 100kb; update-profile parses up to 4mb on its own route
const defaultJsonParser = express.json({ limit: "100kb" });
app.use((req, res, next) => {
  const reqPath = (req.originalUrl || req.url || "").split("?")[0].replace(/\/+$/, "");
  if (req.method === "PUT" && reqPath === "/api/auth/update-profile") {
    return next();
  }
  return defaultJsonParser(req, res, next);
});

app.use(cookieParser());
app.use(
  cors({
    origin: parseCorsOrigins(),
    credentials: true,
  })
);

// Health endpoint before auth middleware for Docker / Render probes
app.get("/api/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    uptime: process.uptime(),
    db: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  });
});

// Clerk authentication middleware
app.use(clerkMiddleware());

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/media", mediaRoutes);
app.use("/api/friends", friendRoutes);
app.use("/api/calls", callRoutes);
app.use("/api/status", statusRoutes);
app.use("/api/stories", storyRoutes);

// Serve built frontend in production (single-origin monolith)
if (process.env.NODE_ENV === "production") {
  const containerPublicPath = path.resolve(__dirname, "../public");
  const monorepoFrontendPath = path.resolve(__dirname, "../../frontend/dist");
  const staticDir = fs.existsSync(path.join(containerPublicPath, "index.html"))
    ? containerPublicPath
    : fs.existsSync(path.join(monorepoFrontendPath, "index.html"))
    ? monorepoFrontendPath
    : null;

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get("/{*splat}", (req, res, next) => {
      if (
        req.path === "/api" ||
        req.path.startsWith("/api/") ||
        req.path === "/socket.io" ||
        req.path.startsWith("/socket.io/")
      ) {
        return next();
      }
      return res.sendFile(path.join(staticDir, "index.html"));
    });
  }
}

let mediaCleanupTimer = null;

const handleShutdown = createGracefulShutdown({
  httpServer: server,
  ioServer: io,
  stopCleanup: () => {
    callManager.destroy();
    if (mediaCleanupTimer) {
      clearInterval(mediaCleanupTimer);
      mediaCleanupTimer = null;
    }
  },
  closeDb: async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  },
});

process.on("SIGTERM", () => handleShutdown("SIGTERM"));
process.on("SIGINT", () => handleShutdown("SIGINT"));

// Start server
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server is running on 0.0.0.0:${PORT}`);
  connectDB();
  mediaCleanupTimer = startMediaCleanupScheduler();
});
