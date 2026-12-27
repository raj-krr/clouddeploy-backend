import type { FilterQuery, SortOrder, Types } from "mongoose";
import { DeploymentService } from "../models/DeploymentService.model.js";
import type {
  DeploymentServiceDTO,
  IDeploymentService,
  PaginatedResult,
} from "../types/domain.js";
import { ApiError } from "../utils/ApiError.js";
import type {
  CreateServiceInput,
  ListServicesQuery,
  UpdateServiceInput,
} from "../validators/service.validator.js";

function toDTO(doc: IDeploymentService & { _id: Types.ObjectId }): DeploymentServiceDTO {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description,
    environment: doc.environment,
    version: doc.version,
    status: doc.status,
    repositoryUrl: doc.repositoryUrl,
    endpointUrl: doc.endpointUrl,
    ownerTeam: doc.ownerTeam,
    replicas: doc.replicas,
    tags: doc.tags,
    lastDeployedAt: doc.lastDeployedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function listServices(
  query: ListServicesQuery
): Promise<PaginatedResult<DeploymentServiceDTO>> {
  const filter: FilterQuery<IDeploymentService> = {};

  if (query.environment) {
    filter.environment = query.environment;
  }
  if (query.status) {
    filter.status = query.status;
  }
  if (query.ownerTeam) {
    filter.ownerTeam = new RegExp(`^${escapeRegex(query.ownerTeam)}$`, "i");
  }
  if (query.search) {
    const safePattern = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ name: safePattern }, { slug: safePattern }, { description: safePattern }];
  }

  const sortOrder: Record<string, SortOrder> =
    query.sort === "oldest"
      ? { createdAt: 1 }
      : query.sort === "name_asc"
        ? { name: 1 }
        : query.sort === "name_desc"
          ? { name: -1 }
          : { createdAt: -1 };

  const skip = (query.page - 1) * query.limit;

  const [rows, total] = await Promise.all([
    DeploymentService.find(filter).sort(sortOrder).skip(skip).limit(query.limit).lean(),
    DeploymentService.countDocuments(filter),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    items: rows.map((row) => toDTO(row)),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
      hasPrev: query.page > 1,
    },
  };
}

export async function getServiceById(id: string): Promise<DeploymentServiceDTO> {
  const doc = await DeploymentService.findById(id).lean();
  if (!doc) {
    throw new ApiError(404, `Deployment service '${id}' not found`, {
      code: "SERVICE_NOT_FOUND",
    });
  }
  return toDTO(doc);
}

export async function createService(input: CreateServiceInput): Promise<DeploymentServiceDTO> {
  const created = await DeploymentService.create({
    ...input,
    lastDeployedAt: input.lastDeployedAt ?? new Date(),
  });
  return toDTO(created.toObject());
}

export async function updateService(
  id: string,
  updates: UpdateServiceInput
): Promise<DeploymentServiceDTO> {
  const patch: UpdateServiceInput & { lastDeployedAt?: Date } = { ...updates };
  if (updates.version && !updates.lastDeployedAt) {
    patch.lastDeployedAt = new Date();
  }

  const updated = await DeploymentService.findByIdAndUpdate(
    id,
    { $set: patch },
    { new: true, runValidators: true }
  ).lean();

  if (!updated) {
    throw new ApiError(404, `Deployment service '${id}' not found`, {
      code: "SERVICE_NOT_FOUND",
    });
  }
  return toDTO(updated);
}

export async function deleteService(id: string): Promise<{ deletedId: string }> {
  const deleted = await DeploymentService.findByIdAndDelete(id);
  if (!deleted) {
    throw new ApiError(404, `Deployment service '${id}' not found`, {
      code: "SERVICE_NOT_FOUND",
    });
  }
  return { deletedId: id };
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
