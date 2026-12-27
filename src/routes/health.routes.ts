import { Router } from "express";
import { getLiveness, getReadiness } from "../controllers/health.controller.js";

const healthRouter = Router();

healthRouter.get("/health", getLiveness);
healthRouter.get("/ready", getReadiness);

export { healthRouter };
