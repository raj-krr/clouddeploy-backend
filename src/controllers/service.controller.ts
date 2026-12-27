import type { Request, Response } from "express";
import * as serviceService from "../services/service.service.js";
import { sendSuccess } from "../utils/ApiResponse.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import type {
  CreateServiceInput,
  ListServicesQuery,
  UpdateServiceInput,
} from "../validators/service.validator.js";

export const list = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListServicesQuery;
  const result = await serviceService.listServices(query);
  sendSuccess(res, 200, "Deployment services fetched successfully", result.items, {
    pagination: result.pagination,
  });
});

export const getOne = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as { id: string };
  const service = await serviceService.getServiceById(id);
  sendSuccess(res, 200, "Deployment service fetched successfully", service);
});

export const create = asyncHandler(async (req: Request, res: Response) => {
  const body = req.body as CreateServiceInput;
  const created = await serviceService.createService(body);
  sendSuccess(res, 201, "Deployment service created successfully", created);
});

export const update = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as { id: string };
  const body = req.body as UpdateServiceInput;
  const updated = await serviceService.updateService(id, body);
  sendSuccess(res, 200, "Deployment service updated successfully", updated);
});

export const remove = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params as { id: string };
  const deleted = await serviceService.deleteService(id);
  sendSuccess(res, 200, "Deployment service deleted successfully", deleted);
});
