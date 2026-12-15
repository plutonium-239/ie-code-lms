import { createRoute, z } from "@hono/zod-openapi";

import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// Shared Generated Session Schema
export const GeneratedSessionSchema = z
    .object({
        id: z.uuid(),
        processId: z.uuid(),
        title: z.string().nullable(),
        numEasy: z.number().int(),
        numMedium: z.number().int(),
        numHard: z.number().int(),
        tags: z.array(z.uuid()),
        contentIds: z.array(z.uuid()),
        questions: z.array(z.uuid()),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("generatedSession");

// # Generate Session

const generateSessionReqSchema = GeneratedSessionSchema.pick({
    title: true,
    numEasy: true,
    numMedium: true,
    numHard: true,
    tags: true,
    contentIds: true,
}).partial({ title: true, tags: true, contentIds: true });

export const generateSessionSpec = createRoute({
    method: "post",
    path: "/create/{process_id}",
    tags: [APITags.GeneratedSessions.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        body: { content: { "application/json": { schema: generateSessionReqSchema } } },
    },
    responses: {
        201: {
            content: { "application/json": { schema: GeneratedSessionSchema } },
            description: "Session generated successfully",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
        502: { content: { "application/json": { schema: ErrorSchema } }, description: "AI service error" },
    },
    description: "Generate a new AI question session",
});

// # Get All Sessions

export const getAllSessionsSpec = createRoute({
    method: "get",
    path: "/all/{process_id}",
    tags: [APITags.GeneratedSessions.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: GeneratedSessionSchema.array() } },
            description: "List of all generated sessions",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get all generated question sessions for a process",
});

// # Bulk Change Session Status

const bulkChangeSessionStatusReqSchema = z.object({ newStatus: z.enum(["Draft", "Published", "Archived"]) });

export const bulkChangeSessionStatusSpec = createRoute({
    method: "patch",
    path: "/{session_id}",
    tags: [APITags.GeneratedSessions.name],
    request: {
        params: z.object({ session_id: z.uuid() }),
        body: { content: { "application/json": { schema: bulkChangeSessionStatusReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: GeneratedSessionSchema } },
            description: "Session status updated",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Session not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Bulk update the status of all questions in a generated session",
});

export const generatedSessionSpecs = {
    prefix: "/generated-session",
    routes: [generateSessionSpec, getAllSessionsSpec, bulkChangeSessionStatusSpec],
} as const satisfies SpecGroup;
