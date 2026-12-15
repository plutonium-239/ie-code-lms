import { createRoute, z } from "@hono/zod-openapi";

import { publishStatusValues, taskTypeValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// Shared Task Schema
export const TaskSchema = z
    .object({
        id: z.uuid(),
        title: z.string(),
        type: z.enum(taskTypeValues),
        processId: z.uuid(),
        description: z.string().optional(),
        dueDate: z.iso.datetime().optional(),
        maxAttempts: z.number().int().optional(),
        duration: z.number().int().optional(),
        passingPercentage: z.number().int().optional(),
        maxMarks: z.number().int().optional(),
        numEasy: z.number().int().optional(),
        numMedium: z.number().int().optional(),
        numHard: z.number().int().optional(),
        status: z.enum(publishStatusValues),
        questions: z.array(z.uuid()),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("task");

// # Create Task

const createTaskReqSchema = TaskSchema.pick({
    title: true,
    type: true,
    processId: true,
    description: true,
    dueDate: true,
    maxAttempts: true,
    duration: true,
    passingPercentage: true,
    numEasy: true,
    numMedium: true,
    numHard: true,
})
    .extend({ questions: z.array(z.uuid()).min(1) })
    .partial({
        maxAttempts: true,
        description: true,
        dueDate: true,
        duration: true,
        passingPercentage: true,
        numEasy: true,
        numMedium: true,
        numHard: true,
    });

export const createTaskSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Tasks.name],
    request: { body: { content: { "application/json": { schema: createTaskReqSchema } } } },
    responses: {
        201: { content: { "application/json": { schema: TaskSchema } }, description: "Task created successfully" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new task",
});

// # Update Task

const updateTaskReqSchema = TaskSchema.pick({
    title: true,
    type: true,
    description: true,
    dueDate: true,
    maxAttempts: true,
    duration: true,
    passingPercentage: true,
    numEasy: true,
    numMedium: true,
    numHard: true,
    status: true,
})
    .extend({ questions: z.array(z.uuid()).min(1) })
    .partial();

export const updateTaskSpec = createRoute({
    method: "patch",
    path: "/update/{task_id}",
    tags: [APITags.Tasks.name],
    request: {
        params: z.object({ task_id: z.uuid() }),
        body: { content: { "application/json": { schema: updateTaskReqSchema } } },
    },
    responses: {
        200: { content: { "application/json": { schema: TaskSchema } }, description: "Task updated successfully" },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Task not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Update a task by ID",
});

// # Get Tasks By Process

export const getTasksByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    tags: [APITags.Tasks.name],
    request: {
        params: z.object({ process_id: z.uuid() }),
        query: z
            .object({
                page: z.coerce.number().int(),
                limit: z.coerce.number().int(),
                query: z.string(),
                type: z.enum(taskTypeValues),
                status: z.enum(publishStatusValues),
            })
            .partial(),
    },
    responses: {
        200: {
            content: { "application/json": { schema: TaskSchema.array() } },
            description: "List of tasks for the process",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get paginated tasks for a specific process",
});

// # Get Task By ID

export const getTaskByIdSpec = createRoute({
    method: "get",
    path: "/{task_id}",
    tags: [APITags.Tasks.name],
    request: { params: z.object({ task_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: TaskSchema } }, description: "Task details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Task not found" },
    },
    description: "Get a specific task by ID",
});

// # Check Title Availability

export const checkTaskTitleSpec = createRoute({
    method: "get",
    path: "/check-title/{process_id}",
    tags: [APITags.Tasks.name],
    request: { params: z.object({ process_id: z.uuid() }), query: z.object({ title: z.string() }) },
    responses: {
        200: {
            content: { "application/json": { schema: z.object({ available: z.boolean() }) } },
            description: "Whether the title is available",
        },
        403: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Not a trainer/admin of this process",
        },
    },
    description: "Check if a task title is available in a process",
});

export const taskSpecs = {
    prefix: "/task",
    routes: [createTaskSpec, updateTaskSpec, getTasksByProcessSpec, getTaskByIdSpec, checkTaskTitleSpec],
} as const satisfies SpecGroup;
