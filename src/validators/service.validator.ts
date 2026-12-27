import { z } from "zod";

const objectIdRegex = /^[a-f\d]{24}$/i;
const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const semverRegex = /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/;

const environments = ["development", "staging", "production"] as const;
const statuses = ["healthy", "degraded", "deploying", "stopped", "failed"] as const;

const httpUrlSchema = z
  .string()
  .trim()
  .url("Must be a valid URL")
  .refine((val) => val.startsWith("http://") || val.startsWith("https://"), {
    message: "URL must use http:// or https:// protocol",
  });

export const serviceIdParamsSchema = z.object({
  id: z.string().regex(objectIdRegex, "Invalid service ID format"),
});

export const listServicesQueryZodSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  environment: z.enum(environments).optional(),
  status: z.enum(statuses).optional(),
  ownerTeam: z.string().trim().max(80).optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(["newest", "oldest", "name_asc", "name_desc"]).default("newest"),
});

export const createServiceBodySchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
    slug: z.string().trim().toLowerCase().regex(slugRegex, "Slug must be lowercase kebab-case"),
    description: z.string().trim().min(5, "Description must be at least 5 characters").max(1000),
    environment: z.enum(environments).default("staging"),
    version: z.string().trim().regex(semverRegex, "Version must follow SemVer (e.g. 1.0.0)"),
    status: z.enum(statuses).default("healthy"),
    repositoryUrl: httpUrlSchema.optional(),
    endpointUrl: httpUrlSchema.optional(),
    ownerTeam: z.string().trim().min(2).max(80),
    replicas: z.coerce.number().int().min(0).max(100).default(1),
    tags: z.array(z.string().trim().min(1).max(32)).max(15).default([]),
    lastDeployedAt: z.coerce.date().optional(),
  })
  .strict();

export const updateServiceBodySchema = createServiceBodySchema
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: "Provide at least one field to update",
  });

export type ListServicesQuery = z.infer<typeof listServicesQueryZodSchema>;
export type CreateServiceInput = z.infer<typeof createServiceBodySchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceBodySchema>;

export const serviceIdParamSchema = { params: serviceIdParamsSchema };
export const listServicesQuerySchema = { query: listServicesQueryZodSchema };
export const createServiceSchema = { body: createServiceBodySchema };
export const updateServiceSchema = {
  params: serviceIdParamsSchema,
  body: updateServiceBodySchema,
};
