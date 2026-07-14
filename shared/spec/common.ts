import type { RouteConfig } from "@hono/zod-openapi";
import { z } from "zod";

// Shared Error Schema for reusable 4xx/5xx responses
export const ErrorSchema = z.object({ message: z.string() });

export type SpecGroup = { prefix: string; routes: readonly RouteConfig[] };
