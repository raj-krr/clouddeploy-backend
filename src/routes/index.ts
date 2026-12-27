import { Router } from "express";
import { env } from "../config/env.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { healthRouter } from "./health.routes.js";
import { opsRouter } from "./ops.routes.js";
import { serviceRouter } from "./service.routes.js";

const rootRouter = Router();

// Root probe routes for Docker HEALTHCHECK, Nginx, and AWS load balancers
rootRouter.use("/", healthRouter);

rootRouter.get("/", (_req, res) => {
  sendSuccess(res, 200, "CloudDeploy API is running", {
    service: "clouddeploy-backend",
    version: env.APP_VERSION,
    docs: {
      health: "/health",
      readiness: "/ready",
      services: "/api/v1/services",
      ops: "/api/v1/ops",
    },
  });
});

// Versioned REST API
const apiV1Router = Router();
apiV1Router.use("/", healthRouter);
apiV1Router.use("/services", serviceRouter);
apiV1Router.use("/ops", opsRouter);

rootRouter.use("/api/v1", apiV1Router);

export { rootRouter };
