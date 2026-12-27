import pino from "pino";
import { env } from "./env.js";

/**
 * Structured JSON logger optimized for Docker stdout/stderr, CloudWatch Logs, and ELK.
 * Automatically redacts sensitive credentials and authorization headers.
 */
export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
  base: {
    service: "clouddeploy-backend",
    environment: env.NODE_ENV,
    version: env.APP_VERSION,
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "req.headers['x-admin-api-key']",
      "body.password",
      "body.token",
      "body.secret",
      "mongoUri",
    ],
    censor: "[REDACTED]",
  },
});
