/**
 * Automated Verification Suite for Socket.IO Auth Middleware & Token Refresh on Reconnect
 */

import http from "http";
import express from "express";
import { Server } from "socket.io";
import { io as Client } from "../../frontend/node_modules/socket.io-client/build/esm/index.js";
import { createSocketAuthMiddleware } from "../src/lib/socket.js";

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

async function runTests() {
  console.log("=================================================");
  console.log("   PULSE: SOCKET AUTH & RECONNECT SUITE");
  console.log("=================================================");

  // 1. Direct unit checks on createSocketAuthMiddleware
  {
    const middleware = createSocketAuthMiddleware({
      verifyJwt: async (token) => {
        if (token === "fresh_token") return { sub: "clerk_123" };
        if (token === "expired_token") {
          const err = new Error("JWT expired");
          err.reason = "token-expired";
          throw err;
        }
        throw new Error("Invalid signature");
      },
      resolveUser: async (clerkId) => ({
        _id: "6500000000000000000000aa",
        clerkId,
        fullName: "Test User",
      }),
    });

    // Missing token -> clear connect_error + NO_TOKEN
    let capturedErr = null;
    await middleware({ handshake: { auth: {}, headers: {} } }, (err) => {
      capturedErr = err || null;
    });
    assert(
      capturedErr?.message === "Authentication error: No token provided" &&
        capturedErr?.data?.code === "NO_TOKEN",
      "1. Missing token produces clear NO_TOKEN authentication error"
    );

    // Expired token -> clear Token expired error + TOKEN_EXPIRED
    capturedErr = null;
    await middleware(
      { handshake: { auth: { token: "expired_token" }, headers: {} } },
      (err) => {
        capturedErr = err || null;
      }
    );
    assert(
      capturedErr?.message === "Authentication error: Token expired" &&
        capturedErr?.data?.code === "TOKEN_EXPIRED",
      "1. Expired token produces clear TOKEN_EXPIRED connect_error"
    );

    // Invalid token -> clear Invalid token error + TOKEN_INVALID
    capturedErr = null;
    await middleware(
      { handshake: { auth: { token: "bad_sig" }, headers: {} } },
      (err) => {
        capturedErr = err || null;
      }
    );
    assert(
      capturedErr?.message === "Authentication error: Invalid token" &&
        capturedErr?.data?.code === "TOKEN_INVALID",
      "1. Invalid token produces clear TOKEN_INVALID connect_error"
    );

    // Fresh token -> binds socket.userId and passes without error
    capturedErr = null;
    const okSocket = {
      handshake: { auth: { token: "fresh_token" }, headers: {} },
    };
    await middleware(okSocket, (err) => {
      capturedErr = err || null;
    });
    assert(
      capturedErr === null &&
        okSocket.userId === "6500000000000000000000aa" &&
        okSocket.clerkUserId === "clerk_123",
      "1. Valid token authenticates handshake and binds user identity"
    );
  }

  // 2. Real Socket.IO Server + Client: expired initial token -> connect_error -> fresh token succeeds
  {
    const app = express();
    const server = http.createServer(app);
    const io = new Server(server, { cors: { origin: "*" } });

    io.use(
      createSocketAuthMiddleware({
        verifyJwt: async (token) => {
          if (token === "token_v2") return { sub: "clerk_live_1" };
          const err = new Error("JWT is expired");
          err.reason = "token-expired";
          throw err;
        },
        resolveUser: async (clerkId) => ({
          _id: "6500000000000000000000bb",
          clerkId,
          fullName: "Live User",
        }),
      })
    );

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    let attempts = 0;
    let retries = 0;
    const connectErrors = [];
    const client = Client(`http://127.0.0.1:${port}`, {
      reconnectionDelay: 50,
      reconnectionDelayMax: 100,
      auth: (cb) => {
        attempts += 1;
        cb({ token: attempts === 1 ? "token_expired" : "token_v2" });
      },
    });

    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error("Timed out waiting for reconnect with fresh token")),
          5000
        );
        client.on("connect_error", (err) => {
          connectErrors.push({ message: err.message, data: err.data });
          // In Socket.IO v4, middleware CONNECT_ERROR destroys active socket reconnect;
          // mirror the client's bounded retry call after refresh.
          if (err.data?.code === "TOKEN_EXPIRED" && retries < 3) {
            retries += 1;
            setTimeout(() => client.connect(), 30);
          }
        });
        client.on("connect", () => {
          clearTimeout(timeout);
          resolve();
        });
      });

      assert(
        connectErrors.length === 1 &&
          connectErrors[0].message === "Authentication error: Token expired" &&
          connectErrors[0].data?.code === "TOKEN_EXPIRED",
        "2. Live Socket.IO client receives structured TOKEN_EXPIRED connect_error on expired token"
      );
      assert(
        attempts === 2 && client.connected === true,
        "2. Socket.IO callback auth refreshes token on retry and connects cleanly"
      );
    } finally {
      client.disconnect();
      io.close();
      server.close();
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
