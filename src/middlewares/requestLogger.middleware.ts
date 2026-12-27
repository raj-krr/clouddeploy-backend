import { randomUUID } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { logger } from "../config/logger.js";

/**
 * Assigns a correlation request ID (respecting safe upstream X-Request-Id from Nginx)
 * and emits structured JSON HTTP access logs on response finish.
 */
export const requestLogger: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const incomingId = req.headers["x-request-id"];
  const safeIncoming =
    typeof incomingId === "string" && /^[a-zA-Z0-9._-]{8,64}$/.test(incomingId)
      ? incomingId
      : randomUUID();

  req.requestId = safeIncoming;
  res.setHeader("X-Request-Id", safeIncoming);

  const startedAt = performance.now();

  res.on("finish", () => {
    const durationMs = Number((performance.now() - startedAt).toFixed(2));
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";

    logger[level](
      {
        event: "http_request",
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs,
        ip: req.ip,
        userAgent: req.get("user-agent"),
      },
      `${req.method} ${req.originalUrl} ${res.statusCode} (${durationMs}ms)`
    );
  });

  next();
};
