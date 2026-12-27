import { Router } from "express";
import * as serviceController from "../controllers/service.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import {
  createServiceSchema,
  listServicesQuerySchema,
  serviceIdParamSchema,
  updateServiceSchema,
} from "../validators/service.validator.js";

const serviceRouter = Router();

serviceRouter
  .route("/")
  .get(validate(listServicesQuerySchema), serviceController.list)
  .post(validate(createServiceSchema), serviceController.create);

serviceRouter
  .route("/:id")
  .get(validate(serviceIdParamSchema), serviceController.getOne)
  .put(validate(updateServiceSchema), serviceController.update)
  .patch(validate(updateServiceSchema), serviceController.update)
  .delete(validate(serviceIdParamSchema), serviceController.remove);

export { serviceRouter };
