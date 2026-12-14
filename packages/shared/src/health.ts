import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
  service: z.string().min(1),
  version: z.string().min(1),
  uptimeSeconds: z.number().nonnegative(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** Readiness adds a database round-trip; liveness stays dependency-free. */
export const readinessResponseSchema = healthResponseSchema.extend({
  status: z.enum(["ok", "unavailable"]),
});

export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;

export const errorResponseSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  details: z.unknown().optional(),
  /** Support reference for the logs; never contains medical data. */
  requestId: z.string().min(1).optional(),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
