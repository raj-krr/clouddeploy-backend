import type { Request, Response } from "express";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";

function assertSimulationEnabled(): void {
  if (!env.ENABLE_FAILURE_SIMULATION) {
    throw new ApiError(
      403,
      "Failure simulation endpoints are disabled (set ENABLE_FAILURE_SIMULATION=true in an isolated test environment)",
      { code: "SIMULATION_DISABLED" }
    );
  }
}

export const simulateError = asyncHandler(async (req: Request, _res: Response) => {
  assertSimulationEnabled();

  logger.warn(
    { event: "simulated_api_error", requestId: req.requestId },
    "Triggering simulated 500 error for troubleshooting demonstration"
  );

  throw new ApiError(500, "Simulated internal server error for observability testing", {
    code: "SIMULATED_ERROR",
  });
});

export const simulateCrash = asyncHandler(async (req: Request, res: Response) => {
  assertSimulationEnabled();

  logger.fatal(
    { event: "simulated_process_crash", requestId: req.requestId },
    "Triggering controlled process exit(1) to verify auto-restart recovery"
  );

  sendSuccess(res, 202, "Controlled crash scheduled in 250ms to verify auto-restart recovery", {
    requestId: req.requestId,
    scheduledExitCode: 1,
    delayMs: 250,
  });

  const timer = setTimeout(() => {
    process.exit(1);
  }, 250);
  timer.unref();
});
