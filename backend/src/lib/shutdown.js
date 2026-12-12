/**
 * Creates a SIGTERM/SIGINT graceful shutdown handler that tears down the cleanup
 * scheduler, Socket.IO server, HTTP server, and MongoDB connection before exiting.
 */
export function createGracefulShutdown({
  httpServer,
  ioServer,
  closeDb,
  stopCleanup,
  exit = (code) => process.exit(code),
  timeoutMs = 10_000,
} = {}) {
  let shuttingDown = false;

  return async function shutdown(signal = "SIGTERM") {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`[Shutdown] Received ${signal}. Closing server gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error("[Shutdown] Timed out waiting for connections to close; exiting.");
      exit(1);
    }, timeoutMs);
    if (typeof forceTimer.unref === "function") {
      forceTimer.unref();
    }

    try {
      if (typeof stopCleanup === "function") {
        stopCleanup();
      }

      if (ioServer && typeof ioServer.close === "function") {
        await new Promise((resolve) => {
          ioServer.close(() => resolve());
        });
      }

      if (httpServer && httpServer.listening && typeof httpServer.close === "function") {
        await new Promise((resolve) => {
          httpServer.close(() => resolve());
        });
      }

      if (typeof closeDb === "function") {
        await closeDb();
      }

      clearTimeout(forceTimer);
      exit(0);
    } catch (error) {
      console.error("[Shutdown] Error during graceful shutdown:", error.message);
      clearTimeout(forceTimer);
      exit(1);
    }
  };
}
