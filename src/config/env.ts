import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const booleanFromEnv = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  APP_VERSION: z.string().trim().min(1).default("1.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(1),

  CORS_ORIGIN: z.string().default("http://localhost:3000,http://localhost:5173"),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(15 * 60 * 1000),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(120),
  ADMIN_API_KEY: z.string().min(16).optional(),
  ENABLE_FAILURE_SIMULATION: booleanFromEnv,

  MONGO_URI: z
    .string()
    .min(1, "MONGO_URI is required")
    .default("mongodb://127.0.0.1:27017/clouddeploy"),
  MONGO_MAX_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
  MONGO_CONNECT_RETRIES: z.coerce.number().int().min(1).max(20).default(5),
  MONGO_RETRY_DELAY_MS: z.coerce.number().int().min(100).max(30000).default(2000),
});

export type AppEnv = z.infer<typeof envSchema>;

function loadEnv(): AppEnv {
  const normalized = {
    ...process.env,
    ADMIN_API_KEY: process.env.ADMIN_API_KEY?.trim() || undefined,
  };

  const parsed = envSchema.safeParse(normalized);
  if (!parsed.success) {
    console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
    process.exit(1);
  }

  if (parsed.data.NODE_ENV === "production") {
    if (
      parsed.data.ADMIN_API_KEY &&
      parsed.data.ADMIN_API_KEY.includes("replace_with_a_strong_random_key")
    ) {
      console.error("FATAL: Refusing to start in production with placeholder ADMIN_API_KEY.");
      process.exit(1);
    }
    if (parsed.data.MONGO_URI.includes("CHANGE_ME_")) {
      console.error("FATAL: Refusing to start in production with placeholder MONGO_URI credentials.");
      process.exit(1);
    }
  }

  return parsed.data;
}

export const env: AppEnv = loadEnv();
