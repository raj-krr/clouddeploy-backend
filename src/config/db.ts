import mongoose from "mongoose";
import { env } from "./env.js";
import { logger } from "./logger.js";

let listenersAttached = false;

function attachConnectionListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on("connected", () => {
    logger.info({ event: "mongo_connected" }, "MongoDB connection established");
  });

  mongoose.connection.on("disconnected", () => {
    logger.warn({ event: "mongo_disconnected" }, "MongoDB connection lost");
  });

  mongoose.connection.on("reconnected", () => {
    logger.info({ event: "mongo_reconnected" }, "MongoDB connection restored");
  });

  mongoose.connection.on("error", (err: Error) => {
    logger.error({ event: "mongo_error", err }, "MongoDB connection error");
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectDatabase(
  uri: string = env.MONGO_URI,
  retries: number = env.MONGO_CONNECT_RETRIES,
  delayMs: number = env.MONGO_RETRY_DELAY_MS
): Promise<mongoose.Connection> {
  mongoose.set("strictQuery", true);
  attachConnectionListeners();

  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await mongoose.connect(uri, {
        maxPoolSize: env.MONGO_MAX_POOL_SIZE,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
      });
      return mongoose.connection;
    } catch (err) {
      lastError = err;
      logger.warn(
        { event: "mongo_connect_retry", attempt, maxRetries: retries, delayMs },
        "MongoDB connection attempt failed; retrying"
      );
      if (attempt < retries) {
        await sleep(delayMs);
      }
    }
  }

  throw lastError;
}

export async function pingDatabase(): Promise<{
  status: "up" | "down";
  latencyMs: number | null;
  readyState: number;
}> {
  const readyState = mongoose.connection.readyState;
  if (readyState !== 1 || !mongoose.connection.db) {
    return { status: "down", latencyMs: null, readyState };
  }

  const start = performance.now();
  try {
    await mongoose.connection.db.admin().ping();
    const latencyMs = Number((performance.now() - start).toFixed(2));
    return { status: "up", latencyMs, readyState };
  } catch (err) {
    logger.error({ event: "mongo_ping_failed", err }, "MongoDB ping failed during readiness check");
    return { status: "down", latencyMs: null, readyState };
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
