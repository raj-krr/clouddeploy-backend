import type { Types } from "mongoose";

export type ServiceEnvironment = "development" | "staging" | "production";
export type ServiceStatus = "healthy" | "degraded" | "deploying" | "stopped" | "failed";

export interface IDeploymentService {
  name: string;
  slug: string;
  description: string;
  environment: ServiceEnvironment;
  version: string;
  status: ServiceStatus;
  repositoryUrl?: string;
  endpointUrl?: string;
  ownerTeam: string;
  replicas: number;
  tags: string[];
  lastDeployedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface DeploymentServiceDTO extends IDeploymentService {
  id: string;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface HealthSnapshot {
  status: "healthy" | "degraded";
  service: string;
  version: string;
  environment: string;
  uptimeSeconds: number;
  timestamp: string;
  checks: {
    database: {
      status: "up" | "down";
      latencyMs: number | null;
      readyState: number;
    };
    memory: {
      rssMb: number;
      heapUsedMb: number;
      heapTotalMb: number;
    };
  };
}

export type ObjectIdLike = Types.ObjectId;

declare global {
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}
