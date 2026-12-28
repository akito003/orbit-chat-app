/**
 * Automated Verification Suite for Health Endpoint & Production DB Fail-Fast:
 * - buildHealthPayload returns 200 ok when connected (readyState=1)
 * - buildHealthPayload returns 503 error when disconnected/connecting/disconnecting (0, 2, 3)
 * - Real Express GET /api/health returns 503 then 200
 * - connectDB exits with code 1 in production on initial connection failure
 * - connectDB logs and returns { connected: false } without exiting in non-production
 * - backend/src/index.js wires buildHealthPayload into /api/health
 */

import fs from "fs";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import { buildHealthPayload, connectDB } from "../src/lib/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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
  console.log("   ORBIT: HEALTH & DB STARTUP SUITE");
  console.log("=================================================\n");

  // 1. buildHealthPayload status codes
  console.log("TEST 1: buildHealthPayload status codes");
  {
    const connected = buildHealthPayload({ readyState: 1, uptime: 42 });
    const disconnected = buildHealthPayload({ readyState: 0, uptime: 42 });
    const connecting = buildHealthPayload({ readyState: 2, uptime: 42 });
    const disconnecting = buildHealthPayload({ readyState: 3, uptime: 42 });

    assert(
      connected.statusCode === 200 &&
        connected.body.status === "ok" &&
        connected.body.db === "connected" &&
        connected.body.uptime === 42,
      "readyState=1 returns 200 { status: 'ok', db: 'connected' }"
    );
    assert(
      disconnected.statusCode === 503 &&
        disconnected.body.status === "error" &&
        disconnected.body.db === "disconnected" &&
        connecting.statusCode === 503 &&
        disconnecting.statusCode === 503,
      "readyState 0, 2, 3 all return 503 { status: 'error', db: 'disconnected' }"
    );
  }

  // 2. Real Express GET /api/health probe
  console.log("\nTEST 2: Express GET /api/health HTTP response");
  {
    let fakeReadyState = 0;
    const app = express();
    app.get("/api/health", (_req, res) => {
      const { statusCode, body } = buildHealthPayload({ readyState: fakeReadyState });
      res.status(statusCode).json(body);
    });

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const port = server.address().port;

    try {
      const downRes = await fetch(`http://127.0.0.1:${port}/api/health`);
      const downBody = await downRes.json();
      fakeReadyState = 1;
      const upRes = await fetch(`http://127.0.0.1:${port}/api/health`);
      const upBody = await upRes.json();

      assert(
        downRes.status === 503 &&
          downBody.db === "disconnected" &&
          upRes.status === 200 &&
          upBody.db === "connected",
        "GET /api/health returns 503 when disconnected and 200 when connected"
      );
    } finally {
      await new Promise((r) => server.close(r));
    }
  }

  // 3. connectDB behavior in production vs development
  console.log("\nTEST 3: connectDB fail-fast in production");
  {
    const quietLogger = { log: () => {}, error: () => {} };

    // Success path
    let exited = null;
    const okRes = await connectDB({
      connectFn: async () => ({ connection: { host: "cluster0.test" } }),
      uri: "mongodb://fake",
      isProduction: true,
      exitFn: (c) => {
        exited = c;
      },
      logger: quietLogger,
    });
    assert(
      okRes.connected === true && okRes.host === "cluster0.test" && exited === null,
      "connectDB resolves cleanly without exiting when connection succeeds"
    );

    // Production failure -> exit(1)
    let prodExitCode = null;
    const prodFail = await connectDB({
      connectFn: async () => {
        throw new Error("DB unreachable");
      },
      uri: "mongodb://fake",
      isProduction: true,
      exitFn: (c) => {
        prodExitCode = c;
      },
      logger: quietLogger,
    });
    assert(
      prodFail.connected === false && prodExitCode === 1,
      "connectDB calls exit(1) in production when initial connection fails"
    );

    // Development failure -> no exit
    let devExitCode = null;
    const devFail = await connectDB({
      connectFn: async () => {
        throw new Error("Local mongod down");
      },
      uri: "mongodb://fake",
      isProduction: false,
      exitFn: (c) => {
        devExitCode = c;
      },
      logger: quietLogger,
    });
    assert(
      devFail.connected === false && devExitCode === null,
      "connectDB does not exit in non-production when initial connection fails"
    );
  }

  // 4. Wiring check in backend/src/index.js
  console.log("\nTEST 4: index.js wiring");
  {
    const indexSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/index.js"),
      "utf8"
    );
    assert(
      indexSrc.includes("buildHealthPayload()") &&
        indexSrc.includes('app.get("/api/health"') &&
        indexSrc.includes("connectDB()"),
      "backend/src/index.js uses buildHealthPayload() inside GET /api/health"
    );
  }

  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exitCode = 1;
});
