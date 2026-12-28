/**
 * Automated Verification Suite for Backend Security Hardening:
 * - Generalized rate limiter (user/IP keys, Retry-After, 429 JSON, expiry cleanup, exact route limits)
 * - Body size limits (100kb global default vs route-specific update-profile limit)
 * - Server config (CORS_ORIGIN parsing, TRUST_PROXY, /api/health, SPA fallback regex, graceful shutdown)
 * - Message text max 4000 characters (schema + controller)
 * - updateProfile strict image data URL + 2 MB decoded size validation
 * - chatWithAi generic client error with server-side logging
 */

import http from "http";
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import mongoose from "mongoose";
import { RATE_LIMITS } from "../src/config/rateLimits.config.js";
import {
  getTrustProxySetting,
  parseCorsOrigins,
} from "../src/config/security.config.js";
import { createGracefulShutdown } from "../src/lib/shutdown.js";
import { createRateLimiter } from "../src/middleware/rateLimit.middleware.js";
import Message, { MAX_MESSAGE_TEXT_LENGTH } from "../src/models/message.model.js";
import { sendMessage } from "../src/controllers/message.controller.js";
import {
  MAX_AVATAR_BYTES,
  updateProfile,
  validateAvatarDataUrl,
} from "../src/controllers/auth.controller.js";
import { chatWithAi } from "../src/controllers/ai.controller.js";

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${label}`);
    failed++;
  }
}

function createMockRes() {
  const headers = {};
  const res = {
    statusCode: 200,
    body: null,
    headers,
    set(key, val) {
      headers[key.toLowerCase()] = val;
      return res;
    },
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

function makeBase64Bytes(byteLength) {
  return Buffer.alloc(byteLength, 0x41).toString("base64");
}

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: BACKEND SECURITY HARDENING SUITE");
  console.log("=================================================");

  // 1. Generalized Rate Limiter: user key vs IP fallback, 429 + Retry-After, expiry cleanup
  {
    let clockMs = 1_000_000;
    const limiter = createRateLimiter({
      windowMs: 60_000,
      max: 2,
      message: "Limit reached",
      cleanupIntervalMs: 0,
      now: () => clockMs,
    });

    const userReq = { user: { _id: "user_1" }, ip: "10.0.0.1" };
    const otherUserReq = { user: { _id: "user_2" }, ip: "10.0.0.1" };
    const ipReq = { ip: "10.0.0.2" };

    let nextCount = 0;
    limiter(userReq, createMockRes(), () => nextCount++);
    limiter(userReq, createMockRes(), () => nextCount++);

    const blockedRes = createMockRes();
    limiter(userReq, blockedRes, () => nextCount++);

    assert(
      nextCount === 2 &&
        blockedRes.statusCode === 429 &&
        blockedRes.body?.message === "Limit reached" &&
        Number(blockedRes.headers["retry-after"]) >= 1,
      "1. Rate limiter returns 429 + JSON message + Retry-After after threshold"
    );

    // Distinct authenticated user on same IP is NOT blocked
    let otherUserAllowed = false;
    limiter(otherUserReq, createMockRes(), () => {
      otherUserAllowed = true;
    });
    assert(
      otherUserAllowed === true,
      "1. Authenticated requests key by user ID independently of shared IP"
    );

    // Unauthenticated request falls back to IP key cleanly
    let ipNext = 0;
    limiter(ipReq, createMockRes(), () => ipNext++);
    limiter(ipReq, createMockRes(), () => ipNext++);
    const ipBlocked = createMockRes();
    limiter(ipReq, ipBlocked, () => ipNext++);
    assert(
      ipNext === 2 && ipBlocked.statusCode === 429,
      "1. Unauthenticated requests key by IP address"
    );

    // Expired entries are cleaned up cleanly so Map doesn't grow unboundedly
    clockMs += 61_000;
    const removedBefore = limiter._store.size;
    limiter.pruneExpired();
    assert(
      removedBefore === 3 && limiter._store.size === 0,
      "1. Expired rate-limit entries are pruned cleanly"
    );
  }

  // 2. Verify all configured endpoint rate limits trigger 429 right after threshold
  {
    const specs = [
      ["POST /api/ai/chat (minute)", RATE_LIMITS.AI_CHAT_MINUTE, 10],
      ["POST /api/ai/chat (day)", RATE_LIMITS.AI_CHAT_DAY, 100],
      ["POST /api/media/signature", RATE_LIMITS.MEDIA_SIGNATURE, 20],
      ["POST /api/friends/request/:userId", RATE_LIMITS.FRIEND_REQUEST, 20],
      ["POST /api/messages/send/:id", RATE_LIMITS.SEND_MESSAGE, 60],
      ["PUT /api/auth/update-profile", RATE_LIMITS.UPDATE_PROFILE, 5],
    ];

    for (const [label, cfg, expectedMax] of specs) {
      assert(cfg.max === expectedMax, `2. Config constant ${label} max === ${expectedMax}`);
      const limiter = createRateLimiter({ ...cfg, cleanupIntervalMs: 0 });
      const req = { user: { _id: "65000000000000000000000a" }, ip: "127.0.0.1" };
      let allowed = 0;
      for (let i = 0; i < expectedMax; i++) {
        limiter(req, createMockRes(), () => allowed++);
      }
      const blocked = createMockRes();
      limiter(req, blocked, () => allowed++);
      assert(
        allowed === expectedMax &&
          blocked.statusCode === 429 &&
          Boolean(blocked.headers["retry-after"]),
        `2. ${label} permits ${expectedMax} and blocks #${expectedMax + 1} with 429 + Retry-After`
      );
    }

    // Combined AI minute (10/min) + daily (100/day) stacking across distinct minute windows
    let aiClock = 1_000_000;
    const aiMin = createRateLimiter({
      ...RATE_LIMITS.AI_CHAT_MINUTE,
      cleanupIntervalMs: 0,
      now: () => aiClock,
    });
    const aiDay = createRateLimiter({
      ...RATE_LIMITS.AI_CHAT_DAY,
      cleanupIntervalMs: 0,
      now: () => aiClock,
    });
    const aiReq = { user: { _id: "65000000000000000000000b" } };
    let aiSuccess = 0;
    for (let window = 0; window < 10; window++) {
      for (let i = 0; i < 10; i++) {
        const res = createMockRes();
        aiMin(aiReq, res, () => aiDay(aiReq, res, () => aiSuccess++));
      }
      aiClock += 61_000;
    }
    const dayBlockedRes = createMockRes();
    aiMin(aiReq, dayBlockedRes, () => aiDay(aiReq, dayBlockedRes, () => aiSuccess++));
    assert(
      aiSuccess === 100 && dayBlockedRes.statusCode === 429,
      "2. AI chat permits 10/min across windows and blocks #101 in the same day"
    );
  }

  // 3. Server config (CORS_ORIGIN, TRUST_PROXY, body limits, SPA fallback regex, graceful shutdown)
  {
    assert(
      JSON.stringify(parseCorsOrigins(undefined)) ===
        JSON.stringify(["http://localhost:5173"]),
      "3. parseCorsOrigins defaults to ['http://localhost:5173']"
    );
    assert(
      JSON.stringify(parseCorsOrigins("https://a.example.com, https://b.example.com ")) ===
        JSON.stringify(["https://a.example.com", "https://b.example.com"]),
      "3. parseCorsOrigins parses comma-separated origins"
    );
    assert(
      getTrustProxySetting("1") === 1 &&
        getTrustProxySetting("true") === 1 &&
        getTrustProxySetting("false") === false &&
        getTrustProxySetting(undefined) === false,
      "3. getTrustProxySetting parses truthy/falsy env values safely"
    );

    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const indexSrc = fs.readFileSync(path.resolve(__dirname, "../src/index.js"), "utf8");
    assert(
      indexSrc.includes('app.get("/api/health"') &&
        indexSrc.includes("buildHealthPayload()") &&
        indexSrc.includes('app.set("trust proxy", trustProxy)') &&
        indexSrc.includes('server.listen(PORT, "0.0.0.0"') &&
        indexSrc.includes("../public") &&
        indexSrc.includes('"/{*splat}"'),
      "3. index.js configures /api/health, TRUST_PROXY, 0.0.0.0 binding, ../public, and Express 5 /{*splat}"
    );

    // Express 5 /{*splat} SPA fallback + /api/health + /api & /socket.io exclusions
    const tmpStaticDir = fs.mkdtempSync(path.join(os.tmpdir(), "pulse-spa-test-"));
    fs.writeFileSync(path.join(tmpStaticDir, "index.html"), "<html><body>PulseSPA</body></html>");
    const spaApp = express();
    spaApp.get("/api/health", (_req, res) => res.status(200).json({ status: "ok" }));
    spaApp.use(express.static(tmpStaticDir));
    spaApp.get("/{*splat}", (req, res, next) => {
      if (
        req.path === "/api" ||
        req.path.startsWith("/api/") ||
        req.path === "/socket.io" ||
        req.path.startsWith("/socket.io/")
      ) {
        return next();
      }
      return res.sendFile(path.join(tmpStaticDir, "index.html"));
    });
    const spaServer = http.createServer(spaApp);
    await new Promise((r) => spaServer.listen(0, "127.0.0.1", r));
    const spaPort = spaServer.address().port;
    try {
      const rootRes = await fetch(`http://127.0.0.1:${spaPort}/`);
      const rootHtml = await rootRes.text();
      const deepRes = await fetch(`http://127.0.0.1:${spaPort}/profile`);
      const deepHtml = await deepRes.text();
      const healthRes = await fetch(`http://127.0.0.1:${spaPort}/api/health`);
      const healthJson = await healthRes.json();
      const missingApiRes = await fetch(`http://127.0.0.1:${spaPort}/api/missing`);
      const socketRes = await fetch(`http://127.0.0.1:${spaPort}/socket.io/?EIO=4`);

      assert(
        rootRes.status === 200 &&
          rootHtml.includes("PulseSPA") &&
          deepRes.status === 200 &&
          deepHtml.includes("PulseSPA") &&
          healthRes.status === 200 &&
          healthJson.status === "ok" &&
          missingApiRes.status === 404 &&
          socketRes.status === 404,
        "3. Express 5 /{*splat} serves SPA on / and /profile, /api/health returns 200 ok, and excludes /api/* & /socket.io/*"
      );
    } finally {
      await new Promise((r) => spaServer.close(r));
      fs.rmSync(tmpStaticDir, { recursive: true, force: true });
    }

    // Body limit separation: global 100kb vs update-profile 4mb
    const testApp = express();
    const defaultJson = express.json({ limit: "100kb" });
    testApp.use((req, res, next) => {
      const p = (req.originalUrl || req.url || "").split("?")[0];
      if (req.method === "PUT" && p === "/api/auth/update-profile") return next();
      return defaultJson(req, res, next);
    });
    testApp.post("/api/messages/send/1", (_req, res) => res.status(200).json({ ok: true }));
    testApp.put("/api/auth/update-profile", express.json({ limit: "4mb" }), (req, res) =>
      res.status(200).json({ size: req.body?.profilePic?.length || 0 })
    );

    const bodyServer = http.createServer(testApp);
    await new Promise((r) => bodyServer.listen(0, "127.0.0.1", r));
    const port = bodyServer.address().port;

    try {
      const oversizedNormal = await fetch(`http://127.0.0.1:${port}/api/messages/send/1`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "x".repeat(150_000) }),
      });
      assert(
        oversizedNormal.status === 413,
        "3. Global 100kb JSON limit rejects oversized payloads on standard routes (413)"
      );

      const largeProfile = await fetch(`http://127.0.0.1:${port}/api/auth/update-profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profilePic: "a".repeat(300_000) }),
      });
      assert(
        largeProfile.status === 200,
        "3. Route-scoped JSON parser permits larger avatar payload on PUT /api/auth/update-profile"
      );
    } finally {
      await new Promise((r) => bodyServer.close(r));
    }

    // Graceful shutdown closes cleanup, io, httpServer, and DB cleanly
    const calls = [];
    let exitedCode = null;
    const shutdown = createGracefulShutdown({
      stopCleanup: () => calls.push("cleanup"),
      ioServer: {
        close: (cb) => {
          calls.push("io");
          cb();
        },
      },
      httpServer: {
        listening: true,
        close: (cb) => {
          calls.push("http");
          cb();
        },
      },
      closeDb: async () => {
        calls.push("db");
      },
      exit: (code) => {
        exitedCode = code;
      },
    });
    await shutdown("SIGTERM");
    await shutdown("SIGINT"); // duplicate signal ignored
    assert(
      calls.join(",") === "cleanup,io,http,db" && exitedCode === 0,
      "3. Graceful shutdown tears down cleanup, io, httpServer, DB once and exits 0"
    );
  }

  // 4. Message.text max 4000 characters (Mongoose schema + sendMessage controller)
  {
    assert(
      MAX_MESSAGE_TEXT_LENGTH === 4000,
      "4. MAX_MESSAGE_TEXT_LENGTH constant is 4000"
    );

    const validMsg = new Message({
      senderId: new mongoose.Types.ObjectId(),
      receiverId: new mongoose.Types.ObjectId(),
      text: "a".repeat(4000),
    });
    const tooLongMsg = new Message({
      senderId: new mongoose.Types.ObjectId(),
      receiverId: new mongoose.Types.ObjectId(),
      text: "a".repeat(4001),
    });
    assert(
      validMsg.validateSync() === undefined && Boolean(tooLongMsg.validateSync()?.errors?.text),
      "4. Message schema validates <= 4000 chars and rejects > 4000 chars"
    );

    const senderId = new mongoose.Types.ObjectId().toString();
    const receiverId = new mongoose.Types.ObjectId().toString();
    let verifyCalled = false;
    const resTooLong = createMockRes();
    await sendMessage(
      {
        params: { id: receiverId },
        user: { _id: senderId },
        body: { text: "b".repeat(4001), media: { uploadId: "up_1" } },
      },
      resTooLong,
      {
        areFriends: async () => true,
        verifyUpload: async () => {
          verifyCalled = true;
          return {};
        },
      }
    );
    assert(
      resTooLong.statusCode === 400 && !verifyCalled,
      "4. sendMessage returns 400 when text > 4000 chars before touching media upload"
    );

    const resOk = createMockRes();
    await sendMessage(
      {
        params: { id: receiverId },
        user: { _id: senderId },
        body: { text: "c".repeat(4000) },
      },
      resOk,
      {
        areFriends: async () => true,
        getSocketIdsFn: () => [],
        createMessageDoc: (data) => ({
          ...data,
          _id: new mongoose.Types.ObjectId().toString(),
          save: async () => {},
        }),
      }
    );
    assert(
      resOk.statusCode === 201 && resOk.body?.text?.length === 4000,
      "4. sendMessage allows 4000-character message and persists it"
    );
  }

  // 5. Avatar validation (valid PNG/JPEG/WebP, reject http(s) URL, wrong MIME, > 2 MB)
  {
    const userId = new mongoose.Types.ObjectId().toString();
    let cloudinaryCalls = 0;
    const mockDeps = {
      cloudinaryClient: {
        uploader: {
          upload: async () => {
            cloudinaryCalls++;
            return { secure_url: "https://res.cloudinary.com/demo/avatar.png" };
          },
        },
      },
      UserModel: {
        findByIdAndUpdate: () => ({
          select: async () => ({
            _id: userId,
            profilePic: "https://res.cloudinary.com/demo/avatar.png",
          }),
        }),
      },
    };

    for (const mime of ["png", "jpeg", "webp"]) {
      const validDataUrl = `data:image/${mime};base64,${makeBase64Bytes(128)}`;
      const res = createMockRes();
      await updateProfile(
        { user: { _id: userId }, body: { profilePic: validDataUrl } },
        res,
        mockDeps
      );
      assert(
        res.statusCode === 200 && res.body?.profilePic.includes("res.cloudinary.com"),
        `5. updateProfile accepts valid data:image/${mime};base64`
      );
    }

    const callsBeforeInvalid = cloudinaryCalls;
    const invalidInputs = [
      ["HTTP URL", "http://example.com/evil.png"],
      ["HTTPS URL", "https://example.com/evil.jpg"],
      ["Wrong MIME SVG", `data:image/svg+xml;base64,${makeBase64Bytes(64)}`],
      ["Wrong MIME GIF", `data:image/gif;base64,${makeBase64Bytes(64)}`],
      ["Non-base64 data URL", "data:image/png,plain-text"],
      ["Over 2 MB decoded", `data:image/png;base64,${makeBase64Bytes(MAX_AVATAR_BYTES + 3)}`],
    ];

    for (const [label, payload] of invalidInputs) {
      const res = createMockRes();
      await updateProfile(
        { user: { _id: userId }, body: { profilePic: payload } },
        res,
        mockDeps
      );
      assert(
        res.statusCode === 400,
        `5. updateProfile rejects ${label} with HTTP 400`
      );
    }

    assert(
      cloudinaryCalls === callsBeforeInvalid &&
        validateAvatarDataUrl(`data:image/png;base64,${makeBase64Bytes(MAX_AVATAR_BYTES)}`).valid === true,
      "5. Rejected avatars never reach Cloudinary and exact 2 MB boundary is allowed"
    );
  }

  // 6. chatWithAi hides raw error.message from clients and logs server-side only
  {
    const origConsoleError = console.error;
    const logged = [];
    console.error = (...args) => logged.push(args);

    try {
      const secretLeakMsg = "Upstream SDK failed: secret_key_12345 quota failure";
      const aiRes = createMockRes();
      await chatWithAi(
        { user: { _id: "65000000000000000000000c" }, body: { message: "Hello" } },
        aiRes,
        {
          isConfigured: () => true,
          AiConversationModel: { findOne: async () => null },
          generateReply: async () => {
            throw new Error(secretLeakMsg);
          },
        }
      );

      assert(
        aiRes.statusCode === 500 &&
          typeof aiRes.body?.message === "string" &&
          !aiRes.body.message.includes("secret_key_12345") &&
          !aiRes.body.message.includes("Upstream SDK"),
        "6. chatWithAi returns generic 500 message to clients without leaking internal error details"
      );
      assert(
        logged.some((args) => args.some((a) => String(a).includes(secretLeakMsg))),
        "6. chatWithAi logs the real error server-side"
      );
    } finally {
      console.error = origConsoleError;
    }
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exit(1);
});
