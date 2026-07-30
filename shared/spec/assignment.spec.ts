import { createRoute, z } from "@hono/zod-openapi";

import { assignmentStatusValues, assignmentTypeValues } from "../enums";
import { APITags } from "./api_tags";
import type { SpecGroup } from "./common";
import { ErrorSchema } from "./common";

// Shared Assignment Schema
export const AssignmentSchema = z
    .object({
        id: z.uuid(),
        processId: z.uuid(),
        type: z.enum(assignmentTypeValues),
        taskId: z.uuid().optional(),
        contentId: z.uuid().optional(),
        assigneeId: z.uuid(),
        title: z.string().optional(),
        status: z.enum(assignmentStatusValues),
        maxAttempts: z.number().int().optional(),
        passingPercentage: z.number().int().optional(),
        isPractice: z.boolean().nullable(),
        dueDate: z.iso.datetime(),
        createdAt: z.iso.datetime(),
        updatedAt: z.iso.datetime(),
    })
    .openapi("assignment");

// # Create Assignment

const createAssignmentReqSchema = AssignmentSchema.pick({
    processId: true,
    type: true,
    taskId: true,
    contentId: true,
    title: true,
    maxAttempts: true,
    passingPercentage: true,
    isPractice: true,
    dueDate: true,
})
    .extend({ assigneeIds: z.uuid().array().min(1) })
    .partial({ title: true, maxAttempts: true, passingPercentage: true, isPractice: true })
    .refine(
        data =>
            (data.type === "Content" && data.contentId && !data.taskId) ||
            (data.type === "Task" && data.taskId && !data.contentId),
        {
            message: "Must provide taskId for type='Task' or contentId for type='Content'",
            path: ["taskId", "contentId"],
        },
    );

export const createAssignmentSpec = createRoute({
    method: "post",
    path: "/create",
    tags: [APITags.Assignments.name],
    request: { body: { content: { "application/json": { schema: createAssignmentReqSchema } } } },
    responses: {
        201: {
            content: { "application/json": { schema: AssignmentSchema.array() } },
            description: "Assignments created successfully",
        },
        404: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Process, assignee, or referenced content/task not found",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Create a new assignment",
});

// # Get Assignments By User

export const getAssignmentsByUserSpec = createRoute({
    method: "get",
    path: "/user/{process_id}/{user_id}",
    tags: [APITags.Assignments.name],
    request: {
        params: z.object({ process_id: z.uuid(), user_id: z.uuid() }),
        query: z.object({
            status: z.enum(assignmentStatusValues).optional(),
            query: z.string().optional(),
            page: z.coerce.number().int().optional(),
            limit: z.coerce.number().int().optional(),
        }),
    },
    responses: {
        200: {
            content: { "application/json": { schema: AssignmentSchema.array() } },
            description: "Assignments for the user",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "User or process not found" },
    },
    description: "Get assignments for a user within a process",
});

// # Get Assignments By Process

export const getAssignmentsByProcessSpec = createRoute({
    method: "get",
    path: "/process/{process_id}",
    tags: [APITags.Assignments.name],
    request: { params: z.object({ process_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: AssignmentSchema.array() } },
            description: "Assignments for the process",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Process not found" },
    },
    description: "Get all assignments for a specific process",
});

// # Get Assignment By ID

export const getAssignmentByIdSpec = createRoute({
    method: "get",
    path: "/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: { params: z.object({ assignment_id: z.uuid() }) },
    responses: {
        200: { content: { "application/json": { schema: AssignmentSchema } }, description: "Assignment details" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
    },
    description: "Get a specific assignment by ID",
});

// # Start Assignment

export const startAssignmentSpec = createRoute({
    method: "patch",
    path: "/start/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: { params: z.object({ assignment_id: z.uuid() }) },
    responses: {
        200: {
            content: { "application/json": { schema: AssignmentSchema } },
            description: "Assignment started successfully",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
        422: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Assignment is already in progress",
        },
    },
    description: "Start an assignment attempt",
});

// # Submit Assignment

const submitAssignmentReqSchema = z.object({
    answers: z.array(z.object({ questionId: z.uuid(), selectedOptionIds: z.array(z.uuid()) })).min(1),
});

export const submitAssignmentSpec = createRoute({
    method: "patch",
    path: "/submit/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: {
        params: z.object({ assignment_id: z.uuid() }),
        body: { content: { "application/json": { schema: submitAssignmentReqSchema } } },
    },
    responses: {
        200: {
            content: { "application/json": { schema: AssignmentSchema } },
            description: "Assignment submitted successfully",
        },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Submit answers for an assignment",
});

// # Ressign Assignment

export const reassignAssignmentSpec = createRoute({
    method: "post",
    path: "/reassign/{assignment_id}",
    tags: [APITags.Assignments.name],
    request: { params: z.object({ assignment_id: z.uuid() }) },
    responses: {
        201: { description: "Reassigned successfully" },
        404: { content: { "application/json": { schema: ErrorSchema } }, description: "Assignment not found" },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Reassign an existing assignment to its assignee (after failure)",
});

// # Assign Trainees

const assignTraineesReqSchema = z
    .object({
        taskId: z.uuid().optional(),
        contentId: z.uuid().optional(),
        traineeIds: z.array(z.uuid()).min(1, "At least one trainee ID is required"),
    })
    .refine(a => !!a.taskId !== !!a.contentId);

export const assignTraineesSpec = createRoute({
    method: "post",
    path: "/assign/",
    tags: [APITags.Assignments.name],
    request: { body: { content: { "application/json": { schema: assignTraineesReqSchema } } } },
    responses: {
        201: { description: "Trainees assigned successfully" },
        404: {
            content: { "application/json": { schema: ErrorSchema } },
            description: "Assignment not found or trainee not in process",
        },
        422: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation failed" },
    },
    description: "Assign trainees to an existing assignment",
});

export const assignmentSpecs = {
    prefix: "/assignment",
    routes: [
        createAssignmentSpec,
        getAssignmentsByUserSpec,
        getAssignmentsByProcessSpec,
        getAssignmentByIdSpec,
        startAssignmentSpec,
        submitAssignmentSpec,
        reassignAssignmentSpec,
        assignTraineesSpec,
    ],
} as const satisfies SpecGroup;
