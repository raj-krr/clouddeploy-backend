import type { Request, Response } from "express";
import { pingDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import type { HealthSnapshot } from "../types/domain.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

function toMb(bytes: number): number {
  return Number((bytes / (1024 * 1024)).toFixed(2));
}

export const getLiveness = asyncHandler(async (_req: Request, res: Response) => {
  sendSuccess(res, 200, "Service is alive", {
    status: "ok",
    service: "clouddeploy-backend",
    version: env.APP_VERSION,
    environment: env.NODE_ENV,
    uptimeSeconds: Number(process.uptime().toFixed(2)),
    timestamp: new Date().toISOString(),
  });
});

export const getReadiness = asyncHandler(async (_req: Request, res: Response) => {
  const database = await pingDatabase();
  const mem = process.memoryUsage();
  const isReady = database.status === "up";

  const snapshot: HealthSnapshot = {
    status: isReady ? "healthy" : "degraded",
    service: "clouddeploy-backend",
    version: env.APP_VERSION,
    environment: env.NODE_ENV,
    uptimeSeconds: Number(process.uptime().toFixed(2)),
    timestamp: new Date().toISOString(),
    checks: {
      database,
      memory: {
        rssMb: toMb(mem.rss),
        heapUsedMb: toMb(mem.heapUsed),
        heapTotalMb: toMb(mem.heapTotal),
      },
    },
  };

  sendSuccess(
    res,
    isReady ? 200 : 503,
    isReady ? "Service is ready" : "Service is degraded: database unavailable",
    snapshot
  );
});
