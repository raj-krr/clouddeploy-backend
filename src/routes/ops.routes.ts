import { Router } from "express";
import { simulateCrash, simulateError } from "../controllers/ops.controller.js";
import { requireOpsKey } from "../middlewares/opsAuth.middleware.js";

const opsRouter = Router();

opsRouter.use(requireOpsKey);
opsRouter.post("/simulate-error", simulateError);
opsRouter.post("/simulate-crash", simulateCrash);

export { opsRouter };
