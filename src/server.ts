import type { Server } from "node:http";
import { createApp } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";

let server: Server | null = null;
let isShuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ event: "server_shutdown_start", signal }, "Starting graceful shutdown");

  const forceExitTimer = setTimeout(() => {
    logger.fatal({ event: "server_shutdown_timeout", signal }, "Forced shutdown after timeout");
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
      logger.info({ event: "http_server_closed" }, "HTTP server stopped accepting connections");
    }

    await disconnectDatabase();
    logger.info({ event: "mongo_disconnected_clean" }, "MongoDB disconnected cleanly");
    clearTimeout(forceExitTimer);
    process.exit(exitCode);
  } catch (err) {
    logger.error({ event: "server_shutdown_error", err }, "Error during graceful shutdown");
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT", 0);
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM", 0);
});

process.on("unhandledRejection", (reason: unknown) => {
  logger.fatal({ event: "unhandled_rejection", err: reason }, "Unhandled promise rejection");
  void shutdown("unhandledRejection", 1);
});

process.on("uncaughtException", (err: Error) => {
  logger.fatal({ event: "uncaught_exception", err }, "Uncaught exception");
  void shutdown("uncaughtException", 1);
});

async function bootstrap(): Promise<void> {
  await connectDatabase();

  const app = createApp();
  server = app.listen(env.PORT, "0.0.0.0", () => {
    logger.info(
      {
        event: "server_started",
        port: env.PORT,
        environment: env.NODE_ENV,
        version: env.APP_VERSION,
        failureSimulationEnabled: env.ENABLE_FAILURE_SIMULATION,
      },
      `CloudDeploy API listening on port ${env.PORT}`
    );
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      logger.fatal(
        { event: "port_in_use", port: env.PORT },
        `Port ${env.PORT} is already in use. Stop the existing process or change PORT.`
      );
      process.exit(1);
    }
    logger.fatal({ event: "http_server_error", err }, "Fatal HTTP server error");
    process.exit(1);
  });
}

bootstrap().catch((err: unknown) => {
  logger.fatal({ event: "bootstrap_failed", err }, "Failed to start CloudDeploy API");
  process.exit(1);
});
