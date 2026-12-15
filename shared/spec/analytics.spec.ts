import { createRoute, z } from "@hono/zod-openapi";

import { attemptTypeValues } from "../enums";
import { APITags } from "./api_tags";
import { baseAttemptSchema, type SpecGroup, ErrorSchema } from "./common";

// Shared schemas (not registered as OpenAPI models — analytics-specific, used in one place each)

const overallProgressSchema = z.object({
    onTrack: z.number().int(),
    behind: z.number().int(),
    ahead: z.number().int(),
});

const batchSummarySchema = z.object({
    overallProgress: overallProgressSchema,
    activeTrainees: z.number().int(),
    contentEngagement: z.number(),
});

const bottleneckSchema = z.object({
    name: z.string(),
    avgTime: z.number(),
    avgScore: z.number(),
    failureRate: z.number(),
});

export const analyzedAttemptSchema = baseAttemptSchema.extend({
    type: z.enum(attemptTypeValues),
    taskId: z.uuid(),
    title: z.string(),
    sourceTitle: z.string(),
    isPractice: z.boolean().optional(),
    tags: z.array(z.string()),
    passingPercentage: z.number().int().optional(),
    maxMarks: z.number().int().optional(),
    traineeId: z.uuid(),
});

const taskAggregateSchema = z.object({ id: z.uuid(), title: z.string(), avgScore: z.number() });

const attemptsResponseSchema = z.object({
    attempts: z.array(analyzedAttemptSchema),
    tasks: z.array(taskAggregateSchema),
    total: z.number().int(),
});

const traineeOverviewSchema = z.object({ completionPercentage: z.number(), status: z.enum(["On Track", "Behind"]) });

// # Batch Summary

export const getBatchSummarySpec = createRoute({
    method: "get",
    path: "/batch/{batch_id}/summary",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ batch_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: batchSummarySchema } }, description: "Batch summary metrics" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Batch not found" },
    },
    description: "Get high-level progress, active trainee, and content engagement metrics for a batch",
});

// # Batch Bottlenecks

export const getBatchBottlenecksSpec = createRoute({
    method: "get",
    path: "/batch/{batch_id}/bottlenecks",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ batch_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.array(bottleneckSchema) } },
            description: "Per-module bottleneck metrics",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Batch not found" },
    },
    description: "Get average time, average score, and failure rate grouped by module/content for a batch",
});

// # Batch Attempts

export const getBatchAttemptsSpec = createRoute({
    method: "get",
    path: "/batch/{batch_id}/attempts",
    tags: [APITags.Analytics.name],
    request: {
        params: z.object({ batch_id: z.uuid() }),
        query: z.object({ page: z.coerce.number().int().optional(), limit: z.coerce.number().int().optional() }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: attemptsResponseSchema } },
            description: "Paginated quiz attempts in the batch plus per-task average scores",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Batch not found" },
    },
    description: "List quiz attempts across assignments and course items in a batch, with per-task average scores",
});

// # Trainee Overview

export const getTraineeOverviewSpec = createRoute({
    method: "get",
    path: "/trainee/{batch_id}/{trainee_id}/overview",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ batch_id: z.uuid(), trainee_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: traineeOverviewSchema } },
            description: "Trainee completion percentage and pacing status",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Batch or trainee not found" },
    },
    description: "Get completion percentage and on-track/behind status for a single trainee in a batch",
});

// # Trainee Attempts Timeline

export const getTraineeAttemptsTimelineSpec = createRoute({
    method: "get",
    path: "/trainee/{batch_id}/{trainee_id}/attempts-timeline",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ batch_id: z.uuid(), trainee_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: attemptsResponseSchema } },
            description: "The trainee's attempts plus the batch-wide per-task averages",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Batch or trainee not found" },
    },
    description:
        "List a single trainee's quiz attempts in a batch, with batch-wide per-task average scores for context",
});

export const analyticsSpecs = {
    prefix: "/analytics",
    routes: [
        getBatchSummarySpec,
        getBatchBottlenecksSpec,
        getBatchAttemptsSpec,
        getTraineeOverviewSpec,
        getTraineeAttemptsTimelineSpec,
    ],
} as const satisfies SpecGroup;
