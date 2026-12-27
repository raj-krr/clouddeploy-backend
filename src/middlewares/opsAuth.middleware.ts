import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Protects sensitive operational endpoints (e.g., controlled failure simulation)
 * using constant-time API key comparison.
 */
export const requireOpsKey: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  if (!env.ADMIN_API_KEY) {
    next(
      new ApiError(403, "Operational endpoint disabled: ADMIN_API_KEY is not configured", {
        code: "OPS_DISABLED",
      })
    );
    return;
  }

  const provided = req.headers["x-admin-api-key"];
  if (typeof provided !== "string" || !safeCompare(provided, env.ADMIN_API_KEY)) {
    next(
      new ApiError(401, "Invalid or missing X-Admin-Api-Key header", {
        code: "UNAUTHORIZED_OPS",
      })
    );
    return;
  }

  next();
};
