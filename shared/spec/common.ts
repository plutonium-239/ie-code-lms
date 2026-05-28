import { z } from "zod";

// Shared Error Schema for reusable 4xx/5xx responses
export const ErrorSchema = z.object({ message: z.string() });
