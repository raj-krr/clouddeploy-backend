import cors, { type CorsOptions } from "cors";
import express, { type Express } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { env } from "./config/env.js";
import { globalErrorHandler } from "./middlewares/error.middleware.js";
import { notFoundHandler } from "./middlewares/notFound.middleware.js";
import { requestLogger } from "./middlewares/requestLogger.middleware.js";
import { rootRouter } from "./routes/index.js";
import { ApiError } from "./utils/ApiError.js";

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "");
}

function buildCorsOptions(): CorsOptions {
  const allowedOrigins = new Set(
    env.CORS_ORIGIN.split(",")
      .map(normalizeOrigin)
      .filter(Boolean)
  );

  return {
    origin(origin, callback) {
      // Allow non-browser clients (curl, Postman, Docker health checks, server-to-server)
      if (!origin) {
        callback(null, true);
        return;
      }

      const normalized = normalizeOrigin(origin);
      if (allowedOrigins.has(normalized)) {
        callback(null, true);
        return;
      }

      callback(
        new ApiError(403, `Origin '${origin}' is not allowed by CORS policy`, {
          code: "CORS_FORBIDDEN",
        })
      );
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-Admin-Api-Key"],
    exposedHeaders: ["X-Request-Id"],
    credentials: true,
    maxAge: 600,
  };
}

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(helmet());
  app.use(cors(buildCorsOptions()));
  app.use(requestLogger);

  const apiLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.RATE_LIMIT_MAX,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: (req) => req.path === "/health" || req.path === "/ready",
    handler: (_req, _res, next) => {
      next(
        new ApiError(429, "Too many requests from this IP. Please retry later.", {
          code: "RATE_LIMIT_EXCEEDED",
        })
      );
    },
  });

  app.use(apiLimiter);
  app.use(express.json({ limit: "64kb" }));
  app.use(express.urlencoded({ extended: false, limit: "64kb" }));

  app.use(rootRouter);

  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}
