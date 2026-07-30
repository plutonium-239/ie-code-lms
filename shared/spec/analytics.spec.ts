import { createRoute, z } from "@hono/zod-openapi";

import { APITags } from "./api_tags";
import { type SpecGroup, ErrorSchema } from "./common";

// Shared schemas

const overallProgressSchema = z
    .object({ onTrack: z.number().int(), behind: z.number().int(), ahead: z.number().int() })
    .openapi("analyticsOverallProgress");

const processSummarySchema = z
    .object({ overallProgress: overallProgressSchema, activeTrainees: z.number().int(), contentEngagement: z.number() })
    .openapi("analyticsProcessSummary");

const bottleneckSchema = z
    .object({ name: z.string(), avgTime: z.number(), avgScore: z.number(), failureRate: z.number() })
    .openapi("analyticsBottleneck");

const attemptSchema = z
    .object({
        assignmentId: z.uuid().optional(),
        taskId: z.uuid(),
        title: z.string(),
        isPractice: z.boolean().optional(),
        partOf: z.string(),
        tags: z.array(z.string()),
        score: z.number(),
        maxMarks: z.number().int().optional(),
        passingPercentage: z.number().int().optional(),
        attempt: z.number().int(),
        lastAttemptDate: z.iso.datetime(),
        traineeId: z.uuid(),
    })
    .openapi("analyticsAttempt");

const taskAggregateSchema = z
    .object({ id: z.uuid(), title: z.string(), avgScore: z.number() })
    .openapi("analyticsTaskAggregate");

const attemptsResponseSchema = z
    .object({ attempts: z.array(attemptSchema), tasks: z.array(taskAggregateSchema) })
    .openapi("analyticsAttemptsResponse");

const analyticsTraineeSchema = z
    .object({ id: z.uuid(), name: z.string(), empId: z.string(), profilePicture: z.string().optional() })
    .openapi("analyticsTrainee");

const traineeOverviewSchema = z
    .object({ completionPercentage: z.number(), status: z.enum(["On Track", "Behind"]) })
    .openapi("analyticsTraineeOverview");

// # Process Summary

export const getProcessSummarySpec = createRoute({
    method: "get",
    path: "/process/{process_id}/summary",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: processSummarySchema } },
            description: "Process summary metrics",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get high-level progress, active trainee, and content engagement metrics for a process",
});

// # Process Bottlenecks

export const getProcessBottlenecksSpec = createRoute({
    method: "get",
    path: "/process/{process_id}/bottlenecks",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.array(bottleneckSchema) } },
            description: "Per-module bottleneck metrics",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get average time, average score, and failure rate grouped by module/content for a process",
});

// # Process All Attempts

export const getProcessAllAttemptsSpec = createRoute({
    method: "get",
    path: "/process/{process_id}/all-attempts",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: attemptsResponseSchema } },
            description: "All quiz attempts in the process plus per-task average scores",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description:
        "List every quiz attempt across assignments and course items in a process, with per-task average scores",
});

// # Process Trainees

export const getProcessTraineesSpec = createRoute({
    method: "get",
    path: "/process/{process_id}/trainees",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.array(analyticsTraineeSchema) } },
            description: "Trainees enrolled in the process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "List all trainees enrolled in a process for analytics drill-down",
});

// # Trainee Overview

export const getTraineeOverviewSpec = createRoute({
    method: "get",
    path: "/trainee/{process_id}/{trainee_id}/overview",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ process_id: z.uuid(), trainee_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: traineeOverviewSchema } },
            description: "Trainee completion percentage and pacing status",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process or trainee not found" },
    },
    description: "Get completion percentage and on-track/behind status for a single trainee in a process",
});

// # Trainee Attempts Timeline

export const getTraineeAttemptsTimelineSpec = createRoute({
    method: "get",
    path: "/trainee/{process_id}/{trainee_id}/attempts-timeline",
    tags: [APITags.Analytics.name],
    request: { params: z.object({ process_id: z.uuid(), trainee_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: attemptsResponseSchema } },
            description: "The trainee's attempts plus the process-wide per-task averages",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process or trainee not found" },
    },
    description:
        "List a single trainee's quiz attempts in a process, with process-wide per-task average scores for context",
});

export const analyticsSpecs = {
    prefix: "/analytics",
    routes: [
        getProcessSummarySpec,
        getProcessBottlenecksSpec,
        getProcessAllAttemptsSpec,
        getProcessTraineesSpec,
        getTraineeOverviewSpec,
        getTraineeAttemptsTimelineSpec,
    ],
} as const satisfies SpecGroup;
