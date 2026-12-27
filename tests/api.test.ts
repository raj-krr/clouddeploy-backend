import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import { ZodError, z } from "zod";

// Set test environment before loading config/logger modules.
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.ENABLE_FAILURE_SIMULATION = "false";

const { createApp } = await import("../src/app.js");
const { env } = await import("../src/config/env.js");
const { globalErrorHandler, normalizeError } = await import(
  "../src/middlewares/error.middleware.js"
);
const { notFoundHandler } = await import("../src/middlewares/notFound.middleware.js");
const { requireOpsKey } = await import("../src/middlewares/opsAuth.middleware.js");
const { validate } = await import("../src/middlewares/validate.middleware.js");
const { ApiError } = await import("../src/utils/ApiError.js");
const {
  createServiceBodySchema,
  listServicesQueryZodSchema,
  serviceIdParamsSchema,
  updateServiceBodySchema,
} = await import("../src/validators/service.validator.js");

function createMockRes() {
  let statusCode = 200;
  let body: Record<string, unknown> | undefined;

  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      body = payload;
      return this;
    },
  } as unknown as Response;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

async function withServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  const app = createApp();
  const server: Server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });

  try {
    const address = server.address() as AddressInfo;
    return await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test("normalizeError maps known error classes to standard HTTP responses", () => {
  const apiErr = normalizeError(new ApiError(422, "Invalid state", { code: "BAD_STATE" }));
  assert.equal(apiErr.statusCode, 422);
  assert.equal(apiErr.code, "BAD_STATE");

  const zodParse = z.object({ port: z.number() }).safeParse({ port: "abc" });
  assert.equal(zodParse.success, false);
  const zodErr = normalizeError(zodParse.error as ZodError);
  assert.equal(zodErr.statusCode, 400);
  assert.equal(zodErr.code, "VALIDATION_ERROR");

  const jsonErr = normalizeError(new SyntaxError("Unexpected token"));
  assert.equal(jsonErr.statusCode, 400);
  assert.equal(jsonErr.code, "MALFORMED_JSON");

  const tooLargeErr = normalizeError({ type: "entity.too.large" });
  assert.equal(tooLargeErr.statusCode, 413);
  assert.equal(tooLargeErr.code, "PAYLOAD_TOO_LARGE");

  const castErr = normalizeError({ name: "CastError", path: "id" });
  assert.equal(castErr.statusCode, 400);
  assert.equal(castErr.code, "INVALID_ID");

  const mongooseValErr = normalizeError({
    name: "ValidationError",
    errors: { name: { path: "name", message: "Required" } },
  });
  assert.equal(mongooseValErr.statusCode, 400);
  assert.equal(mongooseValErr.code, "SCHEMA_VALIDATION_ERROR");

  const dupErr = normalizeError({ code: 11000, keyPattern: { slug: 1 } });
  assert.equal(dupErr.statusCode, 409);
  assert.equal(dupErr.code, "DUPLICATE_RESOURCE");

  const unknownErr = normalizeError(new Error("Sensitive DB password leaked"));
  assert.equal(unknownErr.statusCode, 500);
  assert.equal(unknownErr.code, "INTERNAL_SERVER_ERROR");
  assert.ok(!unknownErr.message.includes("password"));
});

test("globalErrorHandler hides stack traces outside development and includes requestId", () => {
  const req = {
    requestId: "req-test-12345",
    method: "GET",
    originalUrl: "/api/v1/services",
  } as Request;
  const mock = createMockRes();
  const next = (() => {}) as NextFunction;

  globalErrorHandler(new Error("boom"), req, mock.res, next);

  assert.equal(mock.getStatus(), 500);
  const body = mock.getBody();
  assert.equal(body?.success, false);
  assert.equal(body?.code, "INTERNAL_SERVER_ERROR");
  assert.equal(body?.requestId, "req-test-12345");
  assert.equal(body?.stack, undefined);
});

test("validate middleware parses and coerces valid input and forwards errors", () => {
  const schema = { query: z.object({ page: z.coerce.number().int().min(1) }) };
  const middleware = validate(schema);

  const validReq = { query: { page: "3" } } as unknown as Request;
  let calledNext: unknown = "unset";
  middleware(validReq, {} as Response, (err?: unknown) => {
    calledNext = err;
  });
  assert.equal(calledNext, undefined);
  assert.equal((validReq.query as unknown as { page: number }).page, 3);

  const invalidReq = { query: { page: "0" } } as unknown as Request;
  let capturedErr: unknown;
  middleware(invalidReq, {} as Response, (err?: unknown) => {
    capturedErr = err;
  });
  assert.ok(capturedErr instanceof ZodError);
});

test("notFoundHandler emits 404 ROUTE_NOT_FOUND ApiError", () => {
  const req = { method: "DELETE", originalUrl: "/api/v1/missing" } as Request;
  let captured: unknown;
  notFoundHandler(req, {} as Response, (err?: unknown) => {
    captured = err;
  });
  assert.ok(captured instanceof ApiError);
  assert.equal((captured as ApiError).statusCode, 404);
  assert.equal((captured as ApiError).code, "ROUTE_NOT_FOUND");
});

test("requireOpsKey enforces disabled/unauthorized/authorized states", () => {
  const originalKey = env.ADMIN_API_KEY;
  try {
    (env as { ADMIN_API_KEY?: string }).ADMIN_API_KEY = undefined;
    let err1: unknown;
    requireOpsKey({ headers: {} } as Request, {} as Response, (err?: unknown) => {
      err1 = err;
    });
    assert.ok(err1 instanceof ApiError);
    assert.equal((err1 as ApiError).statusCode, 403);

    (env as { ADMIN_API_KEY?: string }).ADMIN_API_KEY = "super-secret-ops-key-1234";
    let err2: unknown;
    requireOpsKey(
      { headers: { "x-admin-api-key": "wrong-key" } } as unknown as Request,
      {} as Response,
      (err?: unknown) => {
        err2 = err;
      }
    );
    assert.ok(err2 instanceof ApiError);
    assert.equal((err2 as ApiError).statusCode, 401);

    let err3: unknown = "unset";
    requireOpsKey(
      { headers: { "x-admin-api-key": "super-secret-ops-key-1234" } } as unknown as Request,
      {} as Response,
      (err?: unknown) => {
        err3 = err;
      }
    );
    assert.equal(err3, undefined);
  } finally {
    (env as { ADMIN_API_KEY?: string }).ADMIN_API_KEY = originalKey;
  }
});

test("service validators enforce SemVer, kebab-case slug, URL protocols, and strict fields", () => {
  const validPayload = {
    name: "Payments API",
    slug: "payments-api",
    description: "Handles idempotent checkout and billing webhooks.",
    environment: "production",
    version: "2.4.1",
    status: "healthy",
    repositoryUrl: "https://github.com/raj-krr/payments-api",
    endpointUrl: "https://api.example.com/payments",
    ownerTeam: "Platform Core",
    replicas: 3,
    tags: ["billing", "critical"],
  };

  assert.equal(createServiceBodySchema.safeParse(validPayload).success, true);

  assert.equal(
    createServiceBodySchema.safeParse({ ...validPayload, slug: "Invalid Slug!" }).success,
    false
  );
  assert.equal(
    createServiceBodySchema.safeParse({ ...validPayload, version: "v2.4" }).success,
    false
  );
  assert.equal(
    createServiceBodySchema.safeParse({ ...validPayload, endpointUrl: "javascript:alert(1)" })
      .success,
    false
  );
  assert.equal(
    createServiceBodySchema.safeParse({ ...validPayload, unknownField: "nope" }).success,
    false
  );

  assert.equal(updateServiceBodySchema.safeParse({}).success, false);
  assert.equal(updateServiceBodySchema.safeParse({ version: "2.5.0" }).success, true);

  assert.equal(serviceIdParamsSchema.safeParse({ id: "507f1f77bcf86cd799439011" }).success, true);
  assert.equal(serviceIdParamsSchema.safeParse({ id: "not-an-object-id" }).success, false);

  const query = listServicesQueryZodSchema.parse({ page: "2", limit: "25", sort: "name_asc" });
  assert.equal(query.page, 2);
  assert.equal(query.limit, 25);
  assert.equal(query.sort, "name_asc");
});

test("HTTP endpoints enforce health, readiness, validation, malformed JSON, and ops guards", async () => {
  await withServer(async (baseUrl) => {
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    assert.ok(rootRes.headers.get("x-request-id"));

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as { success: boolean; data: { status: string } };
    assert.equal(healthJson.success, true);
    assert.equal(healthJson.data.status, "ok");

    // DB is intentionally disconnected in unit tests, so /ready must fail closed with 503
    const readyRes = await fetch(`${baseUrl}/ready`);
    assert.equal(readyRes.status, 503);
    const readyJson = (await readyRes.json()) as { data: { status: string } };
    assert.equal(readyJson.data.status, "degraded");

    const notFoundRes = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundJson = (await notFoundRes.json()) as { code: string };
    assert.equal(notFoundJson.code, "ROUTE_NOT_FOUND");

    const invalidIdRes = await fetch(`${baseUrl}/api/v1/services/not-valid-id`);
    assert.equal(invalidIdRes.status, 400);
    const invalidIdJson = (await invalidIdRes.json()) as { code: string };
    assert.equal(invalidIdJson.code, "VALIDATION_ERROR");

    const badJsonRes = await fetch(`${baseUrl}/api/v1/services`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    });
    assert.equal(badJsonRes.status, 400);
    const badJson = (await badJsonRes.json()) as { code: string };
    assert.equal(badJson.code, "MALFORMED_JSON");

    const badBodyRes = await fetch(`${baseUrl}/api/v1/services`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "A" }),
    });
    assert.equal(badBodyRes.status, 400);
    const badBody = (await badBodyRes.json()) as { code: string };
    assert.equal(badBody.code, "VALIDATION_ERROR");

    const opsRes = await fetch(`${baseUrl}/api/v1/ops/simulate-error`, { method: "POST" });
    assert.ok(opsRes.status === 401 || opsRes.status === 403);
  });
});
