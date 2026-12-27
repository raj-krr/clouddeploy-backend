import { pathToFileURL } from "node:url";
import { connectDatabase, disconnectDatabase } from "../config/db.js";
import { env } from "../config/env.js";
import { logger } from "../config/logger.js";
import { DeploymentService } from "../models/DeploymentService.model.js";
import type { CreateServiceInput } from "../validators/service.validator.js";

const SEED_SERVICES: CreateServiceInput[] = [
  {
    name: "Auth Gateway API",
    slug: "auth-gateway-api",
    description: "Handles JWT issuance, refresh rotation, and OAuth2 callbacks across environments.",
    environment: "production",
    version: "1.4.2",
    status: "healthy",
    ownerTeam: "Platform Security",
    replicas: 2,
    tags: ["auth", "jwt", "critical"],
  },
  {
    name: "Payments Webhook Worker",
    slug: "payments-webhook-worker",
    description: "Processes idempotent billing events with dead-letter retry queues.",
    environment: "production",
    version: "2.1.0",
    status: "healthy",
    ownerTeam: "Billing Core",
    replicas: 2,
    tags: ["payments", "worker", "queue"],
  },
  {
    name: "Notification Dispatch Service",
    slug: "notification-dispatch",
    description: "Sends transactional email and Slack deployment alerts with rate limiting.",
    environment: "staging",
    version: "1.0.5",
    status: "healthy",
    ownerTeam: "Developer Experience",
    replicas: 1,
    tags: ["notifications", "email", "alerts"],
  },
  {
    name: "Analytics Ingestion Pipeline",
    slug: "analytics-ingestion",
    description: "Collects structured HTTP and infrastructure telemetry for dashboard rollups.",
    environment: "staging",
    version: "0.9.3",
    status: "degraded",
    ownerTeam: "Data Platform",
    replicas: 1,
    tags: ["telemetry", "metrics", "etl"],
  },
  {
    name: "Backup Verification Runner",
    slug: "backup-verification-runner",
    description: "Scheduled job validating MongoDB snapshots restored from encrypted S3 buckets.",
    environment: "development",
    version: "1.1.0",
    status: "healthy",
    ownerTeam: "Site Reliability",
    replicas: 1,
    tags: ["mongodb", "s3", "backups"],
  },
];

export async function seedIfEmpty(): Promise<void> {
  const count = await DeploymentService.countDocuments();
  if (count > 0) {
    logger.info({ event: "seed_skipped", existingCount: count }, "Database already populated");
    return;
  }

  await DeploymentService.insertMany(
    SEED_SERVICES.map((svc) => ({ ...svc, lastDeployedAt: new Date() }))
  );
  logger.info({ event: "seed_completed", inserted: SEED_SERVICES.length }, "Seeded initial services");
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  connectDatabase(env.MONGO_URI)
    .then(() => seedIfEmpty())
    .then(() => disconnectDatabase())
    .then(() => process.exit(0))
    .catch((err: unknown) => {
      logger.error({ event: "seed_failed", err }, "Seed execution failed");
      process.exit(1);
    });
}
